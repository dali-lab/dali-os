import { prisma } from "~/lib/db.server";
import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { notify } from "~/lib/notify.server";
import { educationLink } from "./notifications.server";
import { isOfferingManager } from "./access.server";

// The offering's discussion. Instructors post an Announcement (fans out to
// every enrollee) or an ordinary Message; approved students post Messages;
// anyone in the offering replies to a top-level post.
//
// The table is still EducationAnnouncement — see the schema comment. Only the
// feature grew.

const REPLY_LIMIT = 200;

/**
 * Top-level posts, newest first, each with its replies oldest-first (a thread
 * reads forwards even though the list reads backwards).
 */
export async function listDiscussion(
  offeringId: string,
  opts: { and?: Prisma.EducationAnnouncementWhereInput; take?: number } = {},
) {
  const posts = await prisma.educationAnnouncement.findMany({
    where: { AND: [{ offeringId, parentId: null }, ...(opts.and ? [opts.and] : [])] },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: opts.take,
    select: {
      id: true,
      body: true,
      kind: true,
      sentAt: true,
      authorId: true,
      author: { select: { firstName: true, lastName: true } },
      _count: { select: { replies: true } },
      replies: {
        orderBy: { sentAt: "asc" },
        take: REPLY_LIMIT,
        select: {
          id: true,
          body: true,
          sentAt: true,
          authorId: true,
          author: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });
  return posts;
}

/** True when the user may read and post in this offering's discussion. */
export async function canPostInDiscussion(
  offeringId: string,
  userId: string,
): Promise<{ allowed: boolean; isManager: boolean }> {
  if (await isOfferingManager(userId, offeringId)) return { allowed: true, isManager: true };
  const enrolled = await prisma.educationApplication.findFirst({
    where: { offeringId, applicantUserId: userId, status: "Approved" },
    select: { id: true },
  });
  return { allowed: enrolled !== null, isManager: false };
}

/**
 * Instructor broadcast to every Approved enrollee: announcement row, in-app
 * Notification per recipient, best-effort email per recipient.
 */
export async function postAnnouncement(args: {
  offeringId: string;
  authorId: string;
  body: string;
  /** Announcement is manager-only and fans out; Message is quiet. */
  kind?: "Announcement" | "Message";
  /** Set to reply to a top-level post. */
  parentId?: string | null;
  request?: Request;
}, tx?: EventTx): Promise<{ ok: true } | { error: string; status: number }> {
  const body = args.body.trim();
  if (!body) return { error: "Your post can't be empty.", status: 400 };

  const gate = await canPostInDiscussion(args.offeringId, args.authorId);
  if (!gate.allowed) return { error: "Forbidden", status: 403 };

  // A student's post is always a Message: broadcasting to the whole offering
  // is an instructor's call, not something anyone enrolled can trigger.
  const kind = gate.isManager && args.kind !== "Message" ? "Announcement" : "Message";

  // Replies never fan out, and only attach to a top-level post of this
  // offering — one level deep, so a thread stays a conversation.
  let parentId: string | null = null;
  if (args.parentId) {
    const parent = await prisma.educationAnnouncement.findUnique({
      where: { id: args.parentId },
      select: { offeringId: true, parentId: true },
    });
    if (!parent || parent.offeringId !== args.offeringId)
      return { error: "Post not found", status: 404 };
    parentId = parent.parentId ?? args.parentId;
  }

  const offering = await prisma.educationOffering.findUnique({
    where: { id: args.offeringId },
    select: { id: true, title: true },
  });
  if (!offering) return { error: "Offering not found", status: 404 };

  const enrollees = await prisma.educationApplication.findMany({
    where: { offeringId: args.offeringId, status: "Approved" },
    select: {
      applicant: { select: { id: true, daliEmail: true } },
    },
  });

  const quiet = parentId !== null || kind === "Message";
  const recipients = quiet
    ? []
    : enrollees.map((e) => e.applicant).filter((u) => u.id !== args.authorId);

  await withEventsTx(tx, async (db) => {
    const post = await db.educationAnnouncement.create({
      data: {
        offeringId: args.offeringId,
        authorId: args.authorId,
        body,
        kind: parentId ? "Message" : kind,
        parentId,
      },
      select: { id: true },
    });
    await emit(db, {
      type: "education.announcement.posted",
      entityId: post.id,
      actor: memberActor(args.authorId),
      data: { offeringId: args.offeringId, kind: parentId ? "Reply" : kind },
      request: args.request,
      auditMetadata: quiet ? {} : { recipients: recipients.length },
    });
  });

  // Only an announcement interrupts everyone. Messages and replies live in the
  // tab — a discussion that emails the whole offering on every reply stops
  // being one.
  if (quiet) return { ok: true };

  if (recipients.length > 0) {
    // notify() covers both surfaces: in-app rows for everyone, and email per
    // preference — education.announcement defaults to Instant, matching the
    // old email-everyone behavior (portal students reach the same address via
    // the netId fallback in the dispatcher's email chain).
    try {
      await notify({
        eventType: "education.announcement",
        createdByUserId: args.authorId,
        message: { vars: { itemTitle: offering.title }, body },
        recipients: recipients.map((u) => ({
          userId: u.id,
          link: `${educationLink(u, offering.id)}/hub`,
        })),
      });
    } catch (err) {
      console.error("education announcement notifications failed", {
        offeringId: args.offeringId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { ok: true };
}

/**
 * Delete an announcement, message, or reply. The author may delete their own;
 * an offering manager may delete any (route-gated). Deleting a top-level post
 * cascades to its replies via the parent FK. Notifications already sent aren't
 * revoked — they link to the offering hub, not the row.
 */
export async function deleteAnnouncement(args: {
  postId: string;
  offeringId: string;
  actorId: string;
  isManager: boolean;
  request?: Request;
}, tx?: EventTx): Promise<{ ok: true } | { error: string; status: number }> {
  const post = await prisma.educationAnnouncement.findUnique({
    where: { id: args.postId },
    select: { offeringId: true, authorId: true },
  });
  if (!post || post.offeringId !== args.offeringId)
    return { error: "Post not found", status: 404 };
  if (post.authorId !== args.actorId && !args.isManager)
    return { error: "Forbidden", status: 403 };

  await withEventsTx(tx, async (db) => {
    await db.educationAnnouncement.delete({ where: { id: args.postId } });
    await emit(db, {
      type: "education.announcement.deleted",
      entityId: args.postId,
      actor: memberActor(args.actorId),
      data: { offeringId: args.offeringId },
      request: args.request,
    });
  });
  return { ok: true };
}
