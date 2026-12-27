// Outbound Message Layer — the transactional outbox every email / Slack send
// flows through. Producers (notify(), the digest, the transactional per-feature
// pipelines) call enqueueOutbound() instead of sendEmail()/sendDm()/postMessage()
// directly. The enqueue is the idempotency claim: a re-fired producer collides on
// the unique (channel, dedupKey) and no-ops instead of sending twice.
//
// Delivery: drainNow(ids) runs a best-effort pass right after enqueue for low
// latency (interactive flows send within the request); the single-leased
// outbound-drain job (runOutboundDrain) sweeps the rest — claiming rows with a
// CAS lock, retrying transient failures with exponential backoff, deferring
// over-cap sends to the next UTC day, and dead-lettering exhausted messages for
// an operator to inspect in Admin → Communications.
//
// See specs/archive/communication-idempotency.md.

import { isUniqueViolation } from "~/lib/prisma-errors";
import { prisma, Prisma } from "~/lib/db.server";
import { retry } from "~/lib/retry";
import { sendEmail, type EmailAttachment } from "~/lib/gmail";
import { getSender, noteSenderHealth } from "~/lib/gmail-integration.server";
import {
  slackConfigured,
  sendDm,
  postMessage,
  postBlocks,
  editMessage,
  uploadFileToThread,
} from "~/slack/lib/slack-client";
import { getObjectBytes } from "~/lib/s3.server";
import type { KnownBlock } from "@slack/web-api";
import { getAppEnv } from "~/lib/app-env";
import { slackSendAllowed } from "~/slack/lib/send-gate";
import type { EmailSendPurpose } from "~/generated/prisma/client";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

export type OutboundChannel = "email" | "slack_dm" | "slack_channel";

export type EnqueueOutboundArgs = {
  channel: OutboundChannel;
  // Idempotency claim. Null/undefined → always sends (NULLs distinct in the
  // unique index). Use a stable `{feature}.{action}:{entityId}:{recipientRef}`
  // for once-ever sends; omit (or pass a fresh value) to force a re-send.
  dedupKey?: string | null;
  // Email only: which Gmail identity sends this (resolved at drain time).
  purpose?: EmailSendPurpose | null;
  // Rendered destination: email address(es) | Slack user id | Slack channel id.
  target: string;
  recipientUserId?: string | null;
  // The in-app Notification this delivers for (notify() only) — the drain stamps
  // its emailedAt / slackDmAt on success.
  notificationId?: string | null;
  subject?: string | null;
  bodyHtml?: string | null;
  bodyText?: string | null;
  slackText?: string | null;
  ics?: string | null;
  attachments?: EmailAttachment[] | null;
  // slack_channel only: Block Kit (slackText is the fallback), and an S3 key
  // uploaded into the post's thread.
  slackBlocks?: KnownBlock[] | null;
  slackFileKey?: string | null;
  // slack_channel only: the ts of an earlier post in `target` to edit in place.
  slackEditTs?: string | null;
  eventType?: string | null;
  createdByUserId?: string | null;
  // Email only: Reply-To header.
  replyTo?: string | null;
};

export type EnqueueResult = { id: string | null; deduped: boolean };

// Structural client type so enqueueOutbound can run on either the global prisma
// or a $transaction client — letting a producer write the outbound row inside
// its domain transaction (the message is enqueued iff the domain change commits).
type OutboundDb = { outboundMessage: Pick<typeof prisma.outboundMessage, "create"> };

export type DrainConfig = {
  batchSize: number;
  maxConcurrency: number;
  maxAttempts: number;
  baseBackoffSeconds: number;
  lockSeconds: number;
};

const DEFAULT_DRAIN: DrainConfig = {
  batchSize: 50,
  maxConcurrency: 5,
  maxAttempts: 6,
  baseBackoffSeconds: 60,
  lockSeconds: 120,
};


type StoredAttachment = { filename: string; mimeType: string; contentBase64: string };

function encodeAttachments(atts?: EmailAttachment[] | null): StoredAttachment[] | undefined {
  if (!atts || atts.length === 0) return undefined;
  return atts.map((a) => ({
    filename: a.filename,
    mimeType: a.mimeType,
    contentBase64: a.content.toString("base64"),
  }));
}

function decodeAttachments(json: Prisma.JsonValue | null): EmailAttachment[] | undefined {
  if (!Array.isArray(json) || json.length === 0) return undefined;
  return (json as unknown as StoredAttachment[]).map((a) => ({
    filename: a.filename,
    mimeType: a.mimeType,
    content: Buffer.from(a.contentBase64, "base64"),
  }));
}

function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function nextUtcMidnight(now: Date): Date {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d;
}

/**
 * Claim-then-send: writes the outbound row. Returns the id when newly enqueued,
 * or { deduped: true } when a keyed send already claimed this (channel, dedupKey).
 */
export async function enqueueOutbound(
  args: EnqueueOutboundArgs,
  db: OutboundDb = prisma,
): Promise<EnqueueResult> {
  try {
    const row = await db.outboundMessage.create({
      data: {
        channel: args.channel,
        dedupKey: args.dedupKey ?? null,
        purpose: args.purpose ?? null,
        target: args.target,
        recipientUserId: args.recipientUserId ?? null,
        notificationId: args.notificationId ?? null,
        subject: args.subject ?? null,
        bodyHtml: args.bodyHtml ?? null,
        bodyText: args.bodyText ?? null,
        slackText: args.slackText ?? null,
        ics: args.ics ?? null,
        attachments: encodeAttachments(args.attachments) ?? Prisma.DbNull,
        slackBlocks: args.slackBlocks
          ? (args.slackBlocks as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
        slackFileKey: args.slackFileKey ?? null,
        slackEditTs: args.slackEditTs ?? null,
        eventType: args.eventType ?? null,
        createdByUserId: args.createdByUserId ?? null,
        replyTo: args.replyTo ?? null,
      },
      select: { id: true },
    });
    return { id: row.id, deduped: false };
  } catch (err) {
    if (args.dedupKey && isUniqueViolation(err)) return { id: null, deduped: true };
    throw err;
  }
}

/**
 * Best-effort inline drain of specific rows, run right after enqueue so
 * interactive sends go out within the request. Never throws — anything left
 * Pending is swept by the tick drain.
 */
export async function drainNow(ids: Array<string | null>): Promise<void> {
  const clean = ids.filter((id): id is string => Boolean(id));
  if (clean.length === 0) return;
  try {
    await drainRows(clean, DEFAULT_DRAIN);
  } catch (err) {
    console.error("[outbound] inline drain failed:", err);
  }
}

export async function runOutboundDrain(ctx: JobContext): Promise<JobResult> {
  const s = ctx.settings;
  const cfg: DrainConfig = {
    batchSize: s.batchSize ?? DEFAULT_DRAIN.batchSize,
    maxConcurrency: s.maxConcurrency ?? DEFAULT_DRAIN.maxConcurrency,
    maxAttempts: s.maxAttempts ?? DEFAULT_DRAIN.maxAttempts,
    baseBackoffSeconds: s.baseBackoffSeconds ?? DEFAULT_DRAIN.baseBackoffSeconds,
    lockSeconds: s.lockSeconds ?? DEFAULT_DRAIN.lockSeconds,
  };
  const tally = await drainRows(null, cfg);
  const failures = jobFailures("outbound-drain");
  for (const f of tally.failures) failures.record(f.label, f.err);
  const parts = [
    tally.deferred > 0 ? `${tally.deferred} deferred` : null,
    tally.canceled > 0 ? `${tally.canceled} canceled` : null,
  ].filter(Boolean);
  return {
    items: tally.sent,
    ...failures.result(),
    ...(parts.length > 0 ? { note: parts.join(", ") } : {}),
  };
}

type DrainFailure = { label: string; err: unknown };
type DrainTally = { sent: number; deferred: number; canceled: number; failures: DrainFailure[] };
type ProcessOutcome =
  | { kind: "sent" | "deferred" | "canceled" | "skipped" }
  | { kind: "failed"; label: string; err: unknown };

async function drainRows(ids: string[] | null, cfg: DrainConfig): Promise<DrainTally> {
  const tally: DrainTally = { sent: 0, deferred: 0, canceled: 0, failures: [] };
  const now = new Date();
  const candidates = await prisma.outboundMessage.findMany({
    where: {
      // A stale "Sending" (past its lock) is a crashed send we reclaim.
      status: { in: ["Pending", "Sending"] },
      nextAttemptAt: { lte: now },
      ...(ids ? { id: { in: ids } } : {}),
    },
    orderBy: { nextAttemptAt: "asc" },
    take: ids ? undefined : cfg.batchSize,
    select: { id: true },
  });
  if (candidates.length === 0) return tally;

  const queue = candidates.map((c) => c.id);
  const worker = async () => {
    for (;;) {
      const id = queue.shift();
      if (!id) return;
      const outcome = await processOne(id, cfg);
      if (outcome.kind === "sent") tally.sent += 1;
      else if (outcome.kind === "deferred") tally.deferred += 1;
      else if (outcome.kind === "canceled") tally.canceled += 1;
      else if (outcome.kind === "failed") tally.failures.push({ label: outcome.label, err: outcome.err });
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(cfg.maxConcurrency, queue.length) }, worker),
  );
  return tally;
}

async function processOne(id: string, cfg: DrainConfig): Promise<ProcessOutcome> {
  const now = new Date();
  // Atomic CAS claim: the WHERE re-checks status + due, so an inline attempt and
  // the tick can't both own a row. Setting nextAttemptAt into the future locks it.
  const claim = await prisma.outboundMessage.updateMany({
    where: { id, status: { in: ["Pending", "Sending"] }, nextAttemptAt: { lte: now } },
    data: { status: "Sending", nextAttemptAt: new Date(now.getTime() + cfg.lockSeconds * 1000) },
  });
  if (claim.count !== 1) return { kind: "skipped" };

  const row = await prisma.outboundMessage.findUnique({ where: { id } });
  if (!row) return { kind: "skipped" };
  const label = `${row.channel} ${row.id}`;

  let outcome: SendOutcome;
  try {
    outcome = await sendOne(row, (slackTs) =>
      prisma.outboundMessage.update({ where: { id }, data: { slackTs } }),
    );
    if (outcome.cancel) {
      await prisma.outboundMessage.update({
        where: { id },
        data: { status: "Canceled", lastError: outcome.reason ?? "canceled" },
      });
      return { kind: "canceled" };
    }
    if (outcome.deferUntil) {
      await prisma.outboundMessage.update({
        where: { id },
        data: { status: "Pending", nextAttemptAt: outcome.deferUntil, lastError: outcome.reason ?? null },
      });
      return { kind: "deferred" };
    }
  } catch (err) {
    await handleFailure(row.id, row.attempts, err, cfg);
    return { kind: "failed", label, err };
  }

  // Past this point the message is out: nothing below may route to handleFailure, or it is sent again.
  try {
    await retry(
      () =>
        prisma.outboundMessage.update({
          where: { id },
          data: {
            status: "Sent",
            sentAt: new Date(),
            senderId: outcome.senderId ?? row.senderId,
            lastError: null,
          },
        }),
      { backoffsMs: SENT_WRITE_RETRY_MS },
    );
  } catch (err) {
    return { kind: "failed", label: `${label} sent but not marked Sent`, err };
  }
  await bestEffort(label, async () => {
    if (outcome.senderId) {
      await incrementUsage(outcome.senderId);
      await noteSenderHealth(outcome.senderId, null);
    }
  });
  await bestEffort(label, () => markNotificationDelivered(row.notificationId, row.channel));
  return { kind: "sent" };
}

// A row left in Sending is re-sent once its lock expires, so a brief database
// blip on this write must not give up on the first try.
export const SENT_WRITE_RETRY_MS = [250, 1_000, 4_000];

async function bestEffort(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`[outbound] ${label} post-send bookkeeping failed:`, err);
  }
}

type SendOutcome = {
  senderId?: string;
  deferUntil?: Date;
  cancel?: boolean;
  reason?: string;
};

async function sendOne(
  row: {
    channel: string;
    purpose: string | null;
    target: string;
    subject: string | null;
    bodyHtml: string | null;
    bodyText: string | null;
    slackText: string | null;
    ics: string | null;
    attachments: Prisma.JsonValue | null;
    slackBlocks: Prisma.JsonValue | null;
    slackFileKey: string | null;
    slackTs: string | null;
    slackEditTs?: string | null;
    replyTo?: string | null;
  },
  saveSlackTs: (ts: string) => Promise<unknown>,
): Promise<SendOutcome> {
  if (row.channel === "email") {
    const purpose = (row.purpose ?? "General") as EmailSendPurpose;
    const sender = await getSender(purpose);
    if (!sender) throw new Error(`no Gmail sender for purpose ${purpose}`);

    const cap = await senderCap(sender.id);
    if (cap != null && (await usageToday(sender.id)) >= cap) {
      return { deferUntil: nextUtcMidnight(new Date()), reason: `sender ${sender.id} at daily cap (${cap})` };
    }

    try {
      await sendEmail({
        refreshToken: sender.refreshToken,
        from: sender.sendAsEmail,
        to: row.target,
        subject: row.subject ?? "",
        html: row.bodyHtml ?? "",
        // bodyText has been a column and an enqueue arg since the outbox landed,
        // but the email path dropped it — only Slack read it. Passing it through
        // is what lets a template ship a hand-written plain-text part; sendEmail
        // derives one from the HTML when it's absent.
        text: row.bodyText ?? undefined,
        ics: row.ics ?? undefined,
        attachments: decodeAttachments(row.attachments),
        replyTo: row.replyTo ?? undefined,
      });
    } catch (err) {
      await noteSenderHealth(sender.id, err instanceof Error ? err.message : String(err));
      throw err;
    }
    return { senderId: sender.id };
  }

  if (row.channel === "slack_dm" || row.channel === "slack_channel") {
    // Defense-in-depth: never reach real Slack ids from dev/staging even if a
    // producer enqueued one. Cancel rather than retry forever.
    if (!slackConfigured() || !slackSendAllowed()) {
      return { cancel: true, reason: `slack not allowed in ${getAppEnv()}` };
    }
    const text = row.slackText ?? row.bodyText ?? row.subject ?? "";
    if (row.channel === "slack_dm") {
      await sendDm(row.target, text);
      return {};
    }
    if (row.slackEditTs) {
      await editMessage(row.target, row.slackEditTs, text);
      return {};
    }
    if (!row.slackBlocks) {
      const { ts } = await postMessage(row.target, text);
      await saveSlackTs(ts).catch((err) =>
        console.error(`[outbound] slack post ${ts} sent but its ts was not saved:`, err),
      );
      return {};
    }
    let ts = row.slackTs;
    if (!ts) {
      ts = (await postBlocks(row.target, row.slackBlocks as unknown as KnownBlock[], text)).ts;
      await saveSlackTs(ts);
    }
    if (row.slackFileKey) {
      const { body } = await getObjectBytes(row.slackFileKey);
      const filename = row.slackFileKey.split("/").pop() ?? "video.mp4";
      await uploadFileToThread(row.target, ts, body, filename, text);
    }
    return {};
  }

  throw new Error(`unknown outbound channel: ${row.channel}`);
}

async function handleFailure(
  id: string,
  priorAttempts: number,
  err: unknown,
  cfg: DrainConfig,
): Promise<void> {
  const attempts = priorAttempts + 1;
  const msg = (err instanceof Error ? err.message : String(err)).slice(0, 1000);
  if (attempts >= cfg.maxAttempts) {
    await prisma.outboundMessage.update({
      where: { id },
      data: { status: "Dead", attempts, lastError: msg },
    });
    return;
  }
  const backoffMs = cfg.baseBackoffSeconds * 1000 * 2 ** (attempts - 1);
  await prisma.outboundMessage.update({
    where: { id },
    data: {
      status: "Pending",
      attempts,
      nextAttemptAt: new Date(Date.now() + backoffMs),
      lastError: msg,
    },
  });
}

async function markNotificationDelivered(
  notificationId: string | null,
  channel: string,
): Promise<void> {
  if (!notificationId) return;
  const field =
    channel === "email" ? "emailedAt" : channel === "slack_dm" ? "slackDmAt" : null;
  if (!field) return;
  await prisma.notification.updateMany({ where: { id: notificationId }, data: { [field]: new Date() } });
}

async function senderCap(senderId: string): Promise<number | null> {
  const g = await prisma.gmailIntegration.findUnique({
    where: { id: senderId },
    select: { dailyCap: true },
  });
  return g?.dailyCap ?? null;
}

async function usageToday(senderId: string): Promise<number> {
  const u = await prisma.senderDailyUsage.findUnique({
    where: { senderId_day: { senderId, day: utcDay(new Date()) } },
    select: { count: true },
  });
  return u?.count ?? 0;
}

async function incrementUsage(senderId: string): Promise<void> {
  const day = utcDay(new Date());
  await prisma.senderDailyUsage.upsert({
    where: { senderId_day: { senderId, day } },
    create: { senderId, day, count: 1 },
    update: { count: { increment: 1 } },
  });
}
