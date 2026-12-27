import { prisma } from "~/lib/db.server";
import type { EmailSendPurpose } from "~/generated/prisma/client";
import type { JobContext, JobResult } from "~/jobs/registry";
import { PARTNERS_FROM_EMAIL } from "~/lib/app-env";
import { getMessageMetadata, listMessageIds, MailboxError } from "~/email/lib/gmail-mailbox.server";
import {
  classifyDirection,
  getSharedInboxAccount,
  getSharedInboxToken,
  indexMessages,
  isAutoReply,
  relinkPartnerContacts,
  type IndexableMessage,
} from "~/email/lib/mail-index.server";

const MAX_PAGES = 10;
const PAGE_SIZE = 500;
const EXISTING_CHUNK_SIZE = 500;
const METADATA_CONCURRENCY = 8;

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function runSharedInboxIndex(
  address: string,
  { now, settings }: JobContext,
  opts: { purpose?: EmailSendPurpose } = {},
): Promise<JobResult> {
  const purpose = opts.purpose ?? "Hiring";

  const found = await getSharedInboxAccount(address);
  if (!found) {
    return { items: 0, note: `No Shared inbox for ${address}. Add it in Admin → Email, or turn this job off.` };
  }
  const { account } = found;

  let token: string;
  let source: string;
  try {
    const got = await getSharedInboxToken(address, purpose);
    token = got.token;
    source = got.source;
  } catch (err) {
    if (err instanceof MailboxError) throw new Error(`${address}: ${err.message}`, { cause: err });
    throw err;
  }

  const { backfillDays, maxMessagesPerRun, overlapHours } = settings;

  let afterSeconds: number;
  if (account.indexBackfilledAt == null) {
    afterSeconds = Math.floor((now.getTime() - backfillDays * 86_400_000) / 1000);
  } else {
    const maxRow = await prisma.mailMessageIndex.aggregate({
      where: { accountId: account.id },
      _max: { sentAt: true },
    });
    afterSeconds = maxRow._max.sentAt
      ? Math.floor((maxRow._max.sentAt.getTime() - overlapHours * 3_600_000) / 1000)
      : Math.floor((now.getTime() - backfillDays * 86_400_000) / 1000);
  }
  const query = `after:${afterSeconds} -in:chats`;

  const listed: { id: string; threadId: string }[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await listMessageIds(token, { query, max: PAGE_SIZE, pageToken });
    listed.push(...result.messages);
    if (!result.nextPageToken) break;
    pageToken = result.nextPageToken;
  }

  const existingIds = new Set<string>();
  for (let i = 0; i < listed.length; i += EXISTING_CHUNK_SIZE) {
    const chunk = listed.slice(i, i + EXISTING_CHUNK_SIZE).map((m) => m.id);
    const rows = await prisma.mailMessageIndex.findMany({
      where: { accountId: account.id, gmailMessageId: { in: chunk } },
      select: { gmailMessageId: true },
    });
    for (const r of rows) existingIds.add(r.gmailMessageId);
  }

  const missing = listed.filter((m) => !existingIds.has(m.id));
  const toProcess = missing.length > maxMessagesPerRun ? missing.slice(-maxMessagesPerRun) : missing;

  const metas = await mapWithConcurrency(toProcess, METADATA_CONCURRENCY, (m) =>
    getMessageMetadata(token, m.id),
  );

  const indexable: IndexableMessage[] = metas.map((meta) => {
    const direction = classifyDirection(meta, address);
    return {
      id: meta.id,
      threadId: meta.threadId,
      direction,
      subject: meta.subject,
      date: meta.date,
      from: meta.from,
      to: meta.to,
      cc: meta.cc,
      autoReply: direction === "Inbound" ? isAutoReply(meta) : false,
    };
  });

  const created = await indexMessages({ accountId: account.id, inboxAddress: address, metas: indexable });

  const relinked =
    address.toLowerCase() === PARTNERS_FROM_EMAIL
      ? await relinkPartnerContacts(account.id, address, maxMessagesPerRun)
      : 0;

  const checked = await classifyUncheckedInbound(token, account.id, maxMessagesPerRun - toProcess.length);

  const drained = missing.length <= maxMessagesPerRun;
  if (drained && account.indexBackfilledAt == null) {
    await prisma.mailAccount.update({ where: { id: account.id }, data: { indexBackfilledAt: now } });
  }

  const progress = drained ? "backfill complete" : `backfill remaining ${missing.length - toProcess.length}`;
  const note = `indexed ${created} via ${source}; ${progress}${relinked ? `; linked ${relinked} to partner contacts` : ""}${checked ? `; checked ${checked} for auto-replies` : ""}`;

  return { items: created, note };
}

async function classifyUncheckedInbound(token: string, accountId: string, budget: number): Promise<number> {
  if (budget <= 0) return 0;
  const rows = await prisma.mailMessageIndex.findMany({
    where: { accountId, direction: "Inbound", autoReply: null },
    orderBy: { sentAt: "desc" },
    take: budget,
    select: { id: true, gmailMessageId: true },
  });
  if (rows.length === 0) return 0;

  const flags = await mapWithConcurrency(rows, METADATA_CONCURRENCY, async (row) => {
    try {
      return isAutoReply(await getMessageMetadata(token, row.gmailMessageId));
    } catch (err) {
      if (err instanceof MailboxError && err.status === 404) return false;
      throw err;
    }
  });

  const autoIds = rows.filter((_, i) => flags[i]).map((r) => r.id);
  const humanIds = rows.filter((_, i) => !flags[i]).map((r) => r.id);
  if (autoIds.length) {
    await prisma.mailMessageIndex.updateMany({ where: { id: { in: autoIds } }, data: { autoReply: true } });
  }
  if (humanIds.length) {
    await prisma.mailMessageIndex.updateMany({ where: { id: { in: humanIds } }, data: { autoReply: false } });
  }
  return rows.length;
}

export async function runPartnerEmailIndex(ctx: JobContext): Promise<JobResult> {
  return runSharedInboxIndex(PARTNERS_FROM_EMAIL, ctx, { purpose: "Partners" });
}
