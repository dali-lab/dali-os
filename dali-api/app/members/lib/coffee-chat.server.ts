import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { notify } from "~/lib/notify.server";
import { publishNotificationChange } from "~/lib/notify-stream.server";
import { createHash } from "node:crypto";
import { fullName } from "~/lib/display";
import { getUserRoleInstances } from "~/lib/roles";
import { resolvePhotoUrl } from "~/lib/photo";
import {
  ANSWER_TO_CLEAR_EVENTS,
  KIND_EVENTS,
  RESEND_COOLDOWN_MS,
  blocksNewInvite,
  buildRequestHistory,
  coffeeChatViewFor,
  cooldownCopy,
  personDetail,
  requestStateFor,
  type CoffeeChatKind,
  type CoffeeChatView,
  type RequestsBetween,
} from "./coffee-chat";

const linkFor = (inviteId: string) => `/coffee-chats/${inviteId}`;

const REFUSAL_NOUN: Record<CoffeeChatKind, string> = {
  CoffeeChat: "coffee chat invites",
  ResumeReview: "resume review requests",
};

export type PersonCard = {
  id: string;
  name: string;
  firstName: string;
  photoUrl: string | null;
  classYear: number | null;
  role: string | null;
};

async function loadPersonCard(userId: string): Promise<PersonCard> {
  const [user, roles] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true, photoUrl: true, classYear: true },
    }),
    getUserRoleInstances(userId),
  ]);
  return {
    id: userId,
    name: (user && fullName(user)) || "A DALI member",
    firstName: user?.firstName || "A DALI member",
    photoUrl: user?.photoUrl ?? null,
    classYear: user?.classYear ?? null,
    role: roles.find((r) => r.assignmentType !== "Custom")?.label ?? null,
  };
}

async function latestInvite(senderId: string, recipientId: string, kind: CoffeeChatKind) {
  return prisma.coffeeChatInvite.findFirst({
    where: { senderId, recipientId, kind },
    orderBy: { createdAt: "desc" },
    select: { status: true, respondedAt: true },
  });
}

/** Whether the viewer already has an invite out to this person. */
export async function hasOutgoingCoffeeChat(
  senderId: string,
  recipientId: string,
  kind: CoffeeChatKind = "CoffeeChat",
): Promise<boolean> {
  return blocksNewInvite(await latestInvite(senderId, recipientId, kind), new Date());
}

export async function sendCoffeeChatInvite(
  senderId: string,
  recipientId: string,
  kind: CoffeeChatKind = "CoffeeChat",
): Promise<{ error: string } | null> {
  if (senderId === recipientId) return { error: "You can't invite yourself." };
  const recipient = await prisma.user.findUnique({
    where: { id: recipientId },
    select: { daliMember: { select: { id: true } }, openToCoffeeChats: true, openToResumeReviews: true },
  });
  const open = kind === "CoffeeChat" ? recipient?.openToCoffeeChats : recipient?.openToResumeReviews;
  if (!recipient?.daliMember || !open) return { error: `This person isn't taking ${REFUSAL_NOUN[kind]}.` };
  // Already out (or recently declined): succeed quietly, send nothing.
  if (await hasOutgoingCoffeeChat(senderId, recipientId, kind)) return null;

  const invite = await withEvents(async (db) => {
    const created = await db.coffeeChatInvite.create({
      data: { senderId, recipientId, kind },
      select: { id: true },
    });
    await emit(db, {
      type: "community.coffee_chat.invited",
      entityId: created.id,
      actor: memberActor(senderId),
      data: { kind },
    });
    return created;
  });
  const sender = await loadPersonCard(senderId);
  await notify({
    eventType: KIND_EVENTS[kind].invite,
    createdByUserId: senderId,
    message: {
      vars: { personName: sender.name, itemDetail: personDetail(sender) },
      link: linkFor(invite.id),
      dedupKey: `coffee-chat:${invite.id}`,
    },
    recipients: [{ userId: recipientId }],
  });
  return null;
}

export async function respondToCoffeeChat(
  inviteId: string,
  viewerId: string,
  accept: boolean,
  declineReason: string | null = null,
): Promise<{ error: string } | null> {
  const answeredAt = new Date();
  const answered = await withEvents(async (db) => {
    const { count } = await db.coffeeChatInvite.updateMany({
      where: { id: inviteId, recipientId: viewerId, status: "Pending" },
      data: {
        status: accept ? "Accepted" : "Declined",
        respondedAt: answeredAt,
        declineReason: accept ? null : declineReason,
      },
    });
    if (count === 0) return false;
    await emit(db, {
      type: "community.coffee_chat.responded",
      entityId: inviteId,
      actor: memberActor(viewerId),
      data: { accepted: accept },
    });
    return true;
  });
  if (!answered) return { error: "This invite was already answered." };

  await prisma.notification.updateMany({
    where: { recipientUserId: viewerId, eventType: { in: [...ANSWER_TO_CLEAR_EVENTS] }, link: linkFor(inviteId), readAt: null },
    data: { readAt: new Date() },
  });
  publishNotificationChange([viewerId]);

  const invite = await prisma.coffeeChatInvite.findUnique({
    where: { id: inviteId },
    select: {
      senderId: true,
      kind: true,
      sender: { select: { firstName: true, lastName: true } },
      recipient: { select: { firstName: true, lastName: true } },
    },
  });
  if (!invite) return null;
  const events = KIND_EVENTS[invite.kind];
  const senderName = fullName(invite.sender) || "A DALI member";
  const recipientName = fullName(invite.recipient) || "A DALI member";

  if (!accept) {
    const opensAgain = new Date(answeredAt.getTime() + RESEND_COOLDOWN_MS);
    await notify({
      eventType: events.declined,
      createdByUserId: viewerId,
      message: {
        vars: {
          personName: recipientName,
          itemDetail: declineReason ? `Reason: ${declineReason}` : cooldownCopy(invite.kind, opensAgain),
        },
        link: linkFor(inviteId),
        dedupKey: `coffee-chat-declined:${inviteId}`,
      },
      recipients: [{ userId: invite.senderId }],
    });
    return null;
  }

  await notify({
    eventType: events.accepted,
    createdByUserId: invite.senderId,
    message: {
      vars: { personName: senderName },
      link: linkFor(inviteId),
      dedupKey: `coffee-chat-accepted-recipient:${inviteId}`,
    },
    recipients: [{ userId: viewerId }],
  });
  await notify({
    eventType: events.accepted,
    createdByUserId: viewerId,
    message: {
      vars: { personName: recipientName },
      link: linkFor(inviteId),
      dedupKey: `coffee-chat-accepted:${inviteId}`,
    },
    recipients: [{ userId: invite.senderId }],
  });
  return null;
}

export type CoffeeChatPage = CoffeeChatView & {
  other: { id: string; name: string; detail: string; email: string | null };
};

/** The invite as this viewer may see it, or null if it isn't theirs. The other person's email only shows once accepted. */
export async function loadCoffeeChat(inviteId: string, viewerId: string): Promise<CoffeeChatPage | null> {
  const invite = await prisma.coffeeChatInvite.findUnique({
    where: { id: inviteId },
    select: {
      id: true,
      kind: true,
      senderId: true,
      recipientId: true,
      status: true,
      respondedAt: true,
      declineReason: true,
    },
  });
  const view = invite && coffeeChatViewFor(invite, viewerId);
  if (!view) return null;
  const [card, emails] = await Promise.all([
    loadPersonCard(view.otherUserId),
    view.status === "Accepted"
      ? prisma.user.findUnique({
          where: { id: view.otherUserId },
          select: { daliEmail: true, dartmouthEmail: true, personalEmail: true },
        })
      : Promise.resolve(null),
  ]);
  return {
    ...view,
    other: {
      id: card.id,
      name: card.name,
      detail: personDetail(card),
      email: emails ? emails.daliEmail || emails.dartmouthEmail || emails.personalEmail || null : null,
    },
  };
}

/** Every request between the viewer and one member, plus where the viewer's own sending stands per kind. */
export async function loadRequestsBetween(viewerId: string, otherId: string, now = new Date()): Promise<RequestsBetween> {
  const invites = await prisma.coffeeChatInvite.findMany({
    where: {
      OR: [
        { senderId: viewerId, recipientId: otherId },
        { senderId: otherId, recipientId: viewerId },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, kind: true, senderId: true, status: true, createdAt: true, respondedAt: true, declineReason: true },
  });
  const latestSent = (kind: CoffeeChatKind) =>
    invites.find((i) => i.senderId === viewerId && i.kind === kind) ?? null;
  return {
    coffeeChat: requestStateFor(latestSent("CoffeeChat"), now),
    resumeReview: requestStateFor(latestSent("ResumeReview"), now),
    history: buildRequestHistory(invites, viewerId),
  };
}

export type WaitingRequest = { id: string; kind: CoffeeChatKind; sender: PersonCard };

/** Requests addressed to the viewer that are still unanswered, oldest first. */
export async function loadWaitingRequests(viewerId: string): Promise<WaitingRequest[]> {
  const invites = await prisma.coffeeChatInvite.findMany({
    where: { recipientId: viewerId, status: "Pending" },
    orderBy: { createdAt: "asc" },
    select: { id: true, kind: true, senderId: true },
  });
  return Promise.all(
    invites.map(async (i) => {
      const sender = await loadPersonCard(i.senderId);
      return { id: i.id, kind: i.kind, sender: { ...sender, photoUrl: await resolvePhotoUrl(sender.photoUrl) } };
    }),
  );
}

/** A short stable id for one sign-in, safe to hand to the browser. */
export function popupSessionKey(sessionId: string): string {
  return createHash("sha256").update(`coffee-chat-popup:${sessionId}`).digest("hex").slice(0, 16);
}
