// Loader and actions for /email, the unified inbox.

import { redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { cachedForTtl, clearTtlCache } from "~/lib/ttl-cache";
import { requireAuth, isImpersonating, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isAiEnabled } from "~/lib/ai.server";
import { deleteObject, getObjectBytes } from "~/lib/s3.server";
import { isBlockedUpload } from "~/lib/file-validation";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles, isLabMember, type UserRoles } from "~/lib/roles";
import { demoEmailAction, demoEmailPage, isEmailDemo } from "~/email/lib/demo-data.server";
import {
  categoriesForUser,
  findReadableAccount,
  hasPersonalMailConsent,
  mailAccountLabel,
  readableMailAccounts,
  type ReadableMailAccount,
} from "~/email/lib/access.server";
import { logAuditEvent } from "~/lib/audit";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { PERSONAL_MAIL_NOTICE_VERSION } from "~/email/lib/personal-notice";
import { folderQuery, mailFolder } from "~/email/lib/folders";
import { parseFeedCursor } from "~/email/lib/feed";
import { notifyMailCommentMentions } from "~/email/lib/comment-mentions.server";
import { senderAddress } from "~/email/lib/format";
import { resolvePhotoUrl } from "~/lib/photo";
import { recordUserEmail } from "~/lib/user-email.server";
import {
  getMailboxToken,
  getThread,
  inboxUnreadCount,
  listThreads,
  MailboxError,
  modifyThread,
  sendMessage,
  type MailMessage,
  type ThreadSummary,
} from "~/email/lib/gmail-mailbox.server";
import { loadThreadAnnotations } from "~/email/lib/thread-annotations.server";
import { indexMessages, setThreadLink, type IndexableMessage } from "~/email/lib/mail-index.server";

const DALI_EMAIL_SUFFIX = "@dali.dartmouth.edu";

const THREADS_PER_INBOX = 20;
// Keep the whole message comfortably under Gmail's simple-send ceiling once
// base64 inflates the bytes by ~33%.
const MAX_ATTACHMENTS_BYTES = 25 * 1024 * 1024;
const ATTACHMENT_KEY_PREFIX = "uploads/email-attachments/";

export type FeedThread = ThreadSummary & { accountId: string };
// accountId → that inbox's Gmail page token for its next page of threads.
export type FeedCursor = Record<string, string>;

async function requireEmailUser(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) throw redirectToLogin(request);
  if (auth.user.type === "dartmouth" || (!(await isLabMemberSession(auth, request)))) throw redirect("/portal");
  if (isEmailDemo(request)) return { userId: auth.user.sub, roles: null, demo: true as const };
  const roles = await getUserRoles(auth.user.sub, request);
  return { userId: auth.user.sub, roles, demo: false as const };
}

export async function emailAccessDenied(
  user: { id: string; daliEmail: string | null; netId: string | null },
  request: Request,
): Promise<boolean> {
  if (!user.daliEmail && user.netId) return true;
  return !(await isLabMember(user.id, request));
}

// Threads are addressed as "<accountId>~<threadId>" in the URL.
export function parseThreadRef(ref: string | null): { accountId: string; threadId: string } | null {
  const [accountId, threadId] = (ref ?? "").split("~");
  return accountId && threadId ? { accountId, threadId } : null;
}

export function draftVisibleTo(userId: string) {
  return { sentAt: null, OR: [{ shared: true }, { createdById: userId }] };
}

// Per-inbox unread totals for the inbox rail. An inbox that can't be reached
// is left out rather than shown as zero.
export async function loadUnreadCounts(accounts: ReadableMailAccount[]): Promise<Record<string, number>> {
  const counts = await Promise.all(
    accounts.map(async (a) => {
      try {
        return [a.id, await inboxUnreadCount(await getMailboxToken(a))] as const;
      } catch (err) {
        if (!(err instanceof MailboxError)) throw err;
        return null;
      }
    }),
  );
  return Object.fromEntries(counts.filter((c) => c !== null));
}

// Each inbox pages on its own Gmail token, so the cursor is one token per
// inbox. With a cursor, only the inboxes it names are read (the rest have run
// out). An inbox that fails keeps its token so the page can be asked for again.
export async function loadFeed(
  accounts: ReadableMailAccount[],
  query: string,
  includeSpamTrash: boolean,
  cursor?: FeedCursor,
) {
  const errors: string[] = [];
  const next: FeedCursor = {};
  const lists = await Promise.all(
    accounts
      .filter((a) => !cursor || cursor[a.id])
      .map(async (a) => {
        try {
          const token = await getMailboxToken(a);
          const page = await listThreads(token, {
            query,
            max: THREADS_PER_INBOX,
            includeSpamTrash,
            pageToken: cursor?.[a.id],
          });
          if (page.nextPageToken) next[a.id] = page.nextPageToken;
          return page.threads.map((t) => ({ ...t, accountId: a.id }));
        } catch (err) {
          if (!(err instanceof MailboxError)) throw err;
          errors.push(a.id);
          if (cursor?.[a.id]) next[a.id] = cursor[a.id];
          return [];
        }
      }),
  );
  const threads: FeedThread[] = lists.flat().sort((x, y) => y.date.localeCompare(x.date));
  return { threads, errors, next };
}

// Which mail the URL asks for. Shared by the page and its "Load more" route so
// both read the same inboxes with the same query.
function feedScope(url: URL) {
  const inbox = url.searchParams.get("inbox");
  const folder = mailFolder(url.searchParams.get("folder"));
  const search = url.searchParams.get("q")?.trim() ?? "";
  const searchAccounts = url.searchParams.get("in")?.split(",").filter(Boolean) ?? [];
  return {
    inbox,
    folder,
    search,
    includes: (a: ReadableMailAccount) =>
      inbox ? a.id === inbox : searchAccounts.length === 0 || searchAccounts.includes(a.id),
  };
}

// The next page of the feed, for GET /api/email/threads.
export async function loadMoreThreads(request: Request): Promise<Awaited<ReturnType<typeof loadFeed>>> {
  const user = await requireEmailUser(request);
  const url = new URL(request.url);
  const cursor = parseFeedCursor(url.searchParams.get("cursor"));
  const auth = await requireAuth(request);
  if (user.demo || !cursor || (auth.ok && isImpersonating(auth))) return { threads: [], errors: [], next: {} };
  const scope = feedScope(url);
  const accounts = (await readableMailAccounts(user.userId, request)).filter(
    (a) => a.oauthTokens && !a.archived && scope.includes(a),
  );
  return loadFeed(accounts, folderQuery(scope.folder, scope.search), scope.folder.spamTrash, cursor);
}

// Unread total across every inbox the user can read, for the sidebar badge.
// The badge polls this from every open shell (120s, plus every window focus),
// and each hit was a live Gmail round-trip per inbox. Cached per user for a
// minute; reading or un-reading a thread here clears it so the badge follows
// the action, and mail arriving from outside shows within the TTL.
const UNREAD_TOTAL_TTL_MS = 60_000;

function invalidateUnreadTotal(userId: string): void {
  clearTtlCache(`email:unread:${userId}`);
}

export async function loadUnreadTotal(request: Request, userId: string): Promise<number> {
  const auth = await requireAuth(request);
  if (auth.ok && isImpersonating(auth)) return 0;
  return cachedForTtl(`email:unread:${userId}`, UNREAD_TOTAL_TTL_MS, async () => {
    const accounts = (await readableMailAccounts(userId, request)).filter((a) => a.oauthTokens && !a.archived);
    const counts = await loadUnreadCounts(accounts);
    return Object.values(counts).reduce((sum, n) => sum + n, 0);
  });
}

export async function loadEmailPage(request: Request): Promise<EmailPageData> {
  const user = await requireEmailUser(request);
  if (user.demo) return demoEmailPage(request);
  return loadLiveEmailPage(request, user.userId, user.roles);
}

async function loadLiveEmailPage(request: Request, userId: string, roles: UserRoles) {
  const url = new URL(request.url);
  const scope = feedScope(url);
  const { inbox, folder, search } = scope;
  const view = url.searchParams.get("view") === "drafts" ? "drafts" : "inbox";
  const selectedRef = parseThreadRef(url.searchParams.get("t"));

  const accounts = await readableMailAccounts(userId, request);
  // Mail is read with the member's OWN per-inbox tokens, so an impersonating
  // admin would be reading their mail as them. Drop every connection instead:
  // feedAccounts, selectedAccount, drafts and unread all key off `connected`,
  // so this makes the page render its inbox list with no Gmail call issued.
  const auth = await requireAuth(request);
  const mailHidden = auth.ok && isImpersonating(auth);
  const connected = mailHidden ? [] : accounts.filter((a) => a.oauthTokens && !a.archived);
  const feedAccounts = connected.filter(scope.includes);

  const selectedAccount = selectedRef
    ? connected.find((a) => a.id === selectedRef.accountId) ?? null
    : null;
  const [feed, selected, drafts, categories, myConnections, unread] = await Promise.all([
    view === "inbox"
      ? loadFeed(feedAccounts, folderQuery(folder, search), folder.spamTrash)
      : { threads: [], errors: [], next: {} },
    selectedAccount && selectedRef
      ? loadThread(userId, selectedAccount, selectedRef.threadId)
      : null,
    prisma.mailDraft.findMany({
      where: { accountId: { in: connected.map((a) => a.id) }, ...draftVisibleTo(userId) },
      orderBy: { updatedAt: "desc" },
      take: 100,
      include: {
        createdBy: { select: { firstName: true, lastName: true } },
        attachments: { orderBy: { createdAt: "asc" }, select: { id: true, filename: true, contentType: true, sizeBytes: true } },
      },
    }),
    categoriesForUser(userId),
    prisma.mailAccountConnection.findMany({ where: { userId }, select: { accountId: true, syncError: true } }),
    loadUnreadCounts(connected),
  ]);

  if (selected && selectedRef) {
    for (const t of feed.threads) {
      if (t.accountId === selectedRef.accountId && t.id === selectedRef.threadId) t.unread = false;
    }
  }

  return {
    userId,
    mailHidden,
    view,
    inbox,
    folder: folder.key,
    query: search,
    ask: url.searchParams.get("ask") ?? "",
    aiEnabled: isAiEnabled(),
    isAdmin: roles.isAdmin,
    accounts: accounts.map((a) => ({
      id: a.id,
      kind: a.kind,
      address: a.address,
      label: mailAccountLabel(a),
      projectId: a.projectId,
      connected: Boolean(a.oauthTokens),
      syncError: a.syncError,
      archived: a.archived,
    })),
    feed,
    unread,
    selected,
    drafts: drafts.map((d) => ({
      id: d.id,
      accountId: d.accountId,
      threadId: d.threadId,
      to: d.to,
      cc: d.cc,
      bcc: d.bcc,
      subject: d.subject,
      body: d.body,
      shared: d.shared,
      mine: d.createdById === userId,
      author: `${d.createdBy.firstName} ${d.createdBy.lastName}`.trim(),
      updatedAt: d.updatedAt.toISOString(),
      // s3Key stays server-side; the client only needs to label and remove.
      attachments: d.attachments,
    })),
    // Shared-inbox categories open to this user. Signing in to an inbox is
    // each subscriber's own step, so its status is theirs alone.
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      subscribed: c.subscriptions.length > 0,
      inboxes: c.accounts.map(({ account }) => {
        const mine = myConnections.find((m) => m.accountId === account.id);
        return {
          id: account.id,
          address: account.address,
          label: account.displayName ?? account.address,
          connected: Boolean(mine),
          syncError: mine?.syncError ?? null,
        };
      }),
    })),
  };
}

async function loadThread(
  userId: string,
  account: ReadableMailAccount,
  threadId: string,
) {
  let messages: MailMessage[];
  try {
    const token = await getMailboxToken(account);
    messages = await getThread(token, threadId);
    await modifyThread(token, threadId, { remove: ["UNREAD"] });
    invalidateUnreadTotal(userId);
  } catch (err) {
    if (err instanceof MailboxError) return { accountId: account.id, threadId, error: true as const };
    throw err;
  }
  const { comments, linkedUser, linkEnabled } = await loadThreadAnnotations(account, threadId);
  const applicantLink = linkedUser
    ? {
        userId: linkedUser.userId,
        name: `${linkedUser.firstName} ${linkedUser.lastName}`.trim(),
        photoUrl: await resolvePhotoUrl(linkedUser.photoUrl),
        source: linkedUser.source,
      }
    : null;

  return {
    accountId: account.id,
    threadId,
    error: false as const,
    messages,
    comments: await Promise.all(
      comments.map(async (c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        author: {
          id: c.author.id,
          name: `${c.author.firstName} ${c.author.lastName}`.trim(),
          photoUrl: await resolvePhotoUrl(c.author.photoUrl),
        },
        mine: c.authorId === userId,
      })),
    ),
    applicantLink,
    applicantLinksEnabled: linkEnabled,
  };
}

export type EmailPageData = Awaited<ReturnType<typeof loadLiveEmailPage>>;

const field = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

function fromHeader(name: string | null, address: string): string {
  const safe = (name ?? "").replace(/["\\\r\n]/g, "");
  return safe ? `"${safe}" <${address}>` : address;
}

export type DraftInput = {
  threadId?: string | null;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  shared: boolean;
  draftId?: string | null;
};

export function findVisibleDraft(draftId: string, accountId: string, userId: string) {
  return prisma.mailDraft.findFirst({ where: { id: draftId, accountId, ...draftVisibleTo(userId) } });
}

export async function upsertDraft(input: DraftInput, accountId: string, userId: string) {
  const { draftId, ...fields } = input;
  const data = { accountId, ...fields, threadId: fields.threadId || null, updatedById: userId };
  const existing = draftId ? await findVisibleDraft(draftId, accountId, userId) : null;
  return existing
    ? prisma.mailDraft.update({ where: { id: existing.id }, data })
    : prisma.mailDraft.create({ data: { ...data, createdById: userId } });
}

function upsertDraftFromForm(form: FormData, accountId: string, userId: string) {
  return upsertDraft(
    {
      threadId: field(form, "threadId") || null,
      to: field(form, "to"),
      cc: field(form, "cc"),
      bcc: field(form, "bcc"),
      subject: field(form, "subject"),
      body: String(form.get("body") ?? ""),
      shared: form.get("shared") === "on",
      draftId: field(form, "draftId"),
    },
    accountId,
    userId,
  );
}

export const MAIL_COMMENT_MAX = 5000;

export async function addMailComment(args: {
  account: ReadableMailAccount;
  threadId: string;
  userId: string;
  body: string;
  request: Request;
}) {
  const { account, threadId, userId, body, request } = args;
  const comment = await withEvents(async (tx) => {
    const created = await tx.mailComment.create({
      data: { accountId: account.id, threadId, authorId: userId, body: body.slice(0, MAIL_COMMENT_MAX) },
    });
    if (account.kind !== "Personal") {
      await emit(tx, {
        type: "mail_comment.created",
        entityId: created.id,
        actor: memberActor(userId),
        data: { accountId: account.id, threadId },
        request,
      });
    }
    return created;
  });
  void notifyMailCommentMentions({ account, threadId, authorId: userId, body, request }).catch((err) =>
    console.error("mail comment mention notify failed", err),
  );
  return comment;
}

export async function deleteMailComment(commentId: string, userId: string, accountId?: string, request?: Request) {
  return withEvents(async (tx) => {
    const comment = await tx.mailComment.findFirst({
      where: { id: commentId, authorId: userId, ...(accountId ? { accountId } : {}) },
      select: { id: true, accountId: true, threadId: true, account: { select: { kind: true } } },
    });
    if (!comment) return 0;
    await tx.mailComment.delete({ where: { id: comment.id } });
    if (comment.account.kind !== "Personal") {
      await emit(tx, {
        type: "mail_comment.deleted",
        entityId: comment.id,
        actor: memberActor(userId),
        data: { accountId: comment.accountId, threadId: comment.threadId },
        request,
      });
    }
    return 1;
  });
}

export async function changeThreadLabels(
  account: ReadableMailAccount,
  threadId: string,
  change: { add?: string[]; remove?: string[] },
  userId: string,
) {
  await modifyThread(await getMailboxToken(account), threadId, change);
  invalidateUnreadTotal(userId);
}

function draftAttachments(draftId: string) {
  return prisma.mailDraftAttachment.findMany({
    where: { draftId },
    orderBy: { createdAt: "asc" },
    select: { id: true, filename: true, contentType: true, sizeBytes: true },
  });
}

export async function submitEmailAction(request: Request) {
  const user = await requireEmailUser(request);
  const form = await request.formData();
  const intent = field(form, "intent");
  if (user.demo) return demoEmailAction(intent, field(form, "draftId"));
  const { userId, roles } = user;

  if (intent === "consentPersonal") {
    if (!(await isFeatureEnabled("email-personal", userId, roles, request))) {
      return Response.json({ error: "Personal inboxes aren't available to you." }, { status: 403 });
    }
    if (field(form, "agreed") !== PERSONAL_MAIL_NOTICE_VERSION) {
      return Response.json({ error: "Agree to the notice to continue." }, { status: 400 });
    }
    await logAuditEvent({
      action: "email.personal_consent",
      userId,
      targetId: PERSONAL_MAIL_NOTICE_VERSION,
      request,
    });
    // The audit write swallows its own failures, and the connect refuses
    // without this row, so say so here instead of failing at Google's door.
    if (!(await hasPersonalMailConsent(userId))) {
      return Response.json({ error: "Couldn't record your agreement. Try again." }, { status: 500 });
    }
    return { ok: true, consented: true };
  }

  if (intent === "subscribe" || intent === "unsubscribe") {
    const categoryId = field(form, "categoryId");
    const open = await categoriesForUser(userId);
    if (!open.some((c) => c.id === categoryId)) {
      return Response.json({ error: "That category isn't available to you." }, { status: 404 });
    }
    if (intent === "subscribe") {
      await prisma.mailSubscription.upsert({
        where: { categoryId_userId: { categoryId, userId } },
        create: { categoryId, userId },
        update: {},
      });
    } else {
      await prisma.mailSubscription.deleteMany({ where: { categoryId, userId } });
      // Drop your sign-ins to inboxes you can no longer open, so no unused
      // Google tokens linger. One still reachable through another category stays.
      const stillReadable = new Set((await readableMailAccounts(userId, request)).map((a) => a.id));
      const leaving = open.find((c) => c.id === categoryId)!.accounts.map((a) => a.accountId);
      await prisma.mailAccountConnection.deleteMany({
        where: { userId, accountId: { in: leaving.filter((id) => !stillReadable.has(id)) } },
      });
    }
    return { ok: true };
  }

  if (intent === "deleteComment") {
    await deleteMailComment(field(form, "commentId"), userId, undefined, request);
    return { ok: true };
  }

  const account = await findReadableAccount(userId, field(form, "accountId"), request);
  if (!account) return Response.json({ error: "Inbox not found." }, { status: 404 });
  const threadId = field(form, "threadId") || null;

  if (intent === "linkApplicant" || intent === "unlinkApplicant") {
    if (account.kind !== "Shared") {
      return Response.json({ error: "Only shared inboxes support applicant linking." }, { status: 403 });
    }
    if (!threadId) return Response.json({ error: "No thread." }, { status: 400 });

    const hasIndexRows =
      (await prisma.mailMessageIndex.count({ where: { accountId: account.id, threadId } })) > 0;
    if (!hasIndexRows) {
      try {
        const token = await getMailboxToken(account);
        const threadMessages = await getThread(token, threadId);
        const metas: IndexableMessage[] = threadMessages.map((m) => ({
          id: m.id,
          threadId,
          direction:
            senderAddress(m.from).toLowerCase() === account.address.toLowerCase()
              ? ("Outbound" as const)
              : ("Inbound" as const),
          subject: m.subject,
          date: m.date,
          from: m.from,
          to: m.to,
          cc: m.cc,
          autoReply: null,
        }));
        await indexMessages({ accountId: account.id, inboxAddress: account.address, metas });
      } catch (err) {
        if (err instanceof MailboxError) {
          return Response.json({ error: "Gmail didn't respond. Try again." }, { status: 502 });
        }
        throw err;
      }
    }

    const now = new Date();

    if (intent === "unlinkApplicant") {
      await setThreadLink({ accountId: account.id, threadId, target: null, byUserId: userId, now });
      await logAuditEvent({
        action: "email.applicant_unlink",
        userId,
        targetId: `${account.id}~${threadId}`,
        metadata: {},
        request,
      });
      return { ok: true };
    }

    const linkUserId = field(form, "userId");
    if (!linkUserId) return Response.json({ error: "Pick someone to link." }, { status: 400 });
    await setThreadLink({ accountId: account.id, threadId, target: { userId: linkUserId }, byUserId: userId, now });

    // Only addresses the applicant actually wrote from become theirs; a CC'd
    // third party on an outbound reply must not be attached to their account.
    const threadRows = await prisma.mailMessageIndex.findMany({
      where: { accountId: account.id, threadId, direction: "Inbound" },
      select: { fromAddress: true },
    });
    const counterparts = new Set<string>();
    for (const row of threadRows) {
      const address = row.fromAddress.toLowerCase();
      if (address === account.address.toLowerCase()) continue;
      if (address.endsWith(DALI_EMAIL_SUFFIX)) continue;
      counterparts.add(address);
    }
    let warned = false;
    for (const address of counterparts) {
      const result = await recordUserEmail({ userId: linkUserId, address, verified: false });
      if (!result.ok) warned = true;
    }

    await logAuditEvent({
      action: "email.applicant_link",
      userId,
      targetId: `${account.id}~${threadId}`,
      metadata: { userId: linkUserId },
      request,
    });
    return warned
      ? { ok: true, warning: "One address already belongs to another account and wasn't saved." }
      : { ok: true };
  }

  if (intent === "deleteDraft") {
    const where = { id: field(form, "draftId"), accountId: account.id, ...draftVisibleTo(userId) };
    const rows = await prisma.mailDraftAttachment.findMany({ where: { draft: where }, select: { s3Key: true } });
    await prisma.mailDraft.deleteMany({ where });
    await Promise.all(rows.map((r) => deleteObject(r.s3Key).catch(() => {})));
    return { ok: true };
  }

  if (intent === "attach") {
    const s3Key = field(form, "s3Key");
    const filename = field(form, "filename");
    const contentType = field(form, "contentType") || "application/octet-stream";
    const sizeBytes = Number(field(form, "sizeBytes")) || 0;
    if (!s3Key.startsWith(ATTACHMENT_KEY_PREFIX) || isBlockedUpload(filename, contentType)) {
      return Response.json({ error: "That file can't be attached." }, { status: 400 });
    }
    const draft = await upsertDraftFromForm(form, account.id, userId);
    await prisma.mailDraftAttachment.create({ data: { draftId: draft.id, s3Key, filename, contentType, sizeBytes } });
    return Response.json({ ok: true, draftId: draft.id, attachments: await draftAttachments(draft.id) });
  }

  if (intent === "detach") {
    const draft = await findVisibleDraft(field(form, "draftId"), account.id, userId);
    if (!draft) return Response.json({ error: "Draft not found." }, { status: 404 });
    const row = await prisma.mailDraftAttachment.findFirst({
      where: { id: field(form, "attachmentId"), draftId: draft.id },
    });
    if (row) {
      await prisma.mailDraftAttachment.delete({ where: { id: row.id } });
      await deleteObject(row.s3Key).catch(() => {});
    }
    return Response.json({ ok: true, draftId: draft.id, attachments: await draftAttachments(draft.id) });
  }

  if (intent === "disconnect") {
    // Only your own sign-in; teammates keep theirs.
    await prisma.mailAccountConnection.deleteMany({ where: { accountId: account.id, userId } });
    await logAuditEvent({
      action: "email.account.disconnect",
      userId,
      targetId: account.id,
      metadata: { kind: account.kind },
      request,
    });
    return { ok: true };
  }

  if (intent === "archiveInbox") {
    await prisma.mailInboxArchive.upsert({
      where: { accountId_userId: { accountId: account.id, userId } },
      create: { accountId: account.id, userId },
      update: {},
    });
    return { ok: true };
  }

  if (intent === "restoreInbox") {
    await prisma.mailInboxArchive.deleteMany({ where: { accountId: account.id, userId } });
    return { ok: true };
  }

  if (intent === "comment") {
    const body = field(form, "body");
    if (!threadId || !body) return Response.json({ error: "Write a comment first." }, { status: 400 });
    await addMailComment({ account, threadId, userId, body, request });
    return { ok: true };
  }

  if (intent === "archive" || intent === "markUnread") {
    if (!threadId) return Response.json({ error: "No thread." }, { status: 400 });
    try {
      await changeThreadLabels(
        account,
        threadId,
        intent === "archive" ? { remove: ["INBOX"] } : { add: ["UNREAD"] },
        userId,
      );
    } catch (err) {
      if (err instanceof MailboxError) return Response.json({ error: "Gmail didn't respond. Try again." }, { status: 502 });
      throw err;
    }
    return { ok: true };
  }

  if (intent === "saveDraft" || intent === "send") {
    const draft = await upsertDraftFromForm(form, account.id, userId);

    if (intent === "saveDraft") return { ok: true, draftId: draft.id };

    if (!draft.to) return Response.json({ error: "Add a recipient.", draftId: draft.id }, { status: 400 });

    const attachmentRows = await prisma.mailDraftAttachment.findMany({ where: { draftId: draft.id } });
    if (attachmentRows.reduce((sum, a) => sum + a.sizeBytes, 0) > MAX_ATTACHMENTS_BYTES) {
      return Response.json({ error: "Attachments are too large to send.", draftId: draft.id }, { status: 400 });
    }
    let attachments: { filename: string; contentType: string; bytes: Buffer }[];
    try {
      attachments = await Promise.all(
        attachmentRows.map(async (a) => ({
          filename: a.filename,
          contentType: a.contentType,
          bytes: (await getObjectBytes(a.s3Key)).body,
        })),
      );
    } catch {
      return Response.json({ error: "Couldn't load an attachment. Your draft is saved.", draftId: draft.id }, { status: 502 });
    }

    try {
      const token = await getMailboxToken(account);
      let inReplyTo: string | undefined;
      let references: string | undefined;
      let subject = draft.subject;
      if (draft.threadId) {
        const last = (await getThread(token, draft.threadId)).at(-1);
        inReplyTo = last?.messageId || undefined;
        references = last?.references;
        if (!subject && last) subject = /^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`;
      }
      await sendMessage(token, {
        from: fromHeader(mailAccountLabel(account), account.address),
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc,
        subject,
        body: draft.body,
        threadId: draft.threadId,
        inReplyTo,
        references,
        attachments,
      });
    } catch (err) {
      if (err instanceof MailboxError) {
        return Response.json({ error: "Couldn't send. Your draft is saved.", draftId: draft.id }, { status: 502 });
      }
      throw err;
    }
    await prisma.mailDraft.update({ where: { id: draft.id }, data: { sentAt: new Date() } });
    return { ok: true, sent: true };
  }

  return Response.json({ error: "Unknown action." }, { status: 400 });
}
