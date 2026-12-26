// Digest emails: one batched email per member summarizing what they haven't
// read, for (user, eventType) pairs whose NotificationPreference is Daily or
// Weekly. Runs as two registered jobs (notification-digest-daily/-weekly) on a
// 15-minute tick. Each member's digest goes out in the window after their ET
// hour (their own choice in Settings, else the job's configured hour; weekly
// also gates on the job's weekday). The outbox row keyed
// `digest:{freq}:{user}:{ET day}` is the per-member sent-today cursor.
//
// `emailedAt IS NULL` inside the cadence window is the row selection.
// Claim-before-send: the rows are marked emailed AND the digest is enqueued to
// the outbox in one transaction, so a crash can't leave rows unmarked (and
// re-sent); the outbox then owns delivery (retry + dead-letter).

import { prisma } from "~/lib/db.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { getFrontendUrl } from "~/lib/app-env";
import { escapeHtml } from "~/lib/email";
import {
  DEFAULT_SETTINGS_PATH,
  MEMBER_COLORS,
  primaryButton,
  footerText,
  renderMemberFrame,
  smallLabel,
} from "~/email/lib/member-frame";
import { getZonedParts, zonedWallTimeUtc, APPLICATION_TZ } from "~/lib/timezone";
import { NOT_CANCELLED_MEETING } from "~/lib/notifications.server";
import { EVENT_TYPES, type EventDef } from "~/lib/notification-events";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

export type DigestFrequency = "Daily" | "Weekly";

// Collection windows carry slack past the nominal cadence so a late job
// start can't orphan rows; pre-feature rows (emailedAt null forever) age out.
const WINDOW_MS: Record<DigestFrequency, number> = {
  Daily: 26 * 3_600_000,
  Weekly: 8 * 24 * 3_600_000,
};

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

// Exported for jobs that gate on the ET weekday (standup prompts).
export function weekdayInZone(date: Date): number {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: APPLICATION_TZ,
    weekday: "short",
  }).format(date);
  return WEEKDAY_INDEX[name] ?? 0;
}

export type DigestSchedule = {
  sendHourEt: number;
  // Only consulted for Weekly (0=Sun … 6=Sat).
  sendWeekday?: number;
};

/** Pure gate for jobs with one lab-wide send time (standup prompts, timesheet
 *  reminders): has today's (ET) send moment arrived without a send since? */
export function shouldRunDigest(
  freq: DigestFrequency,
  lastSuccessAt: Date | null,
  now: Date,
  schedule: DigestSchedule,
): boolean {
  if (!digestDue(freq, now, schedule.sendHourEt, schedule.sendWeekday)) return false;
  const { year, month, day } = getZonedParts(now, APPLICATION_TZ);
  const sendMoment = zonedWallTimeUtc(year, month, day, schedule.sendHourEt, 0, APPLICATION_TZ);
  return lastSuccessAt === null || lastSuccessAt < sendMoment;
}

/** Pure gate: has today's (ET) send moment at `hourEt` arrived? */
export function digestDue(
  freq: DigestFrequency,
  now: Date,
  hourEt: number,
  sendWeekday = 1,
): boolean {
  if (freq === "Weekly" && weekdayInZone(now) !== sendWeekday) return false;
  const { year, month, day } = getZonedParts(now, APPLICATION_TZ);
  return now >= zonedWallTimeUtc(year, month, day, hourEt, 0, APPLICATION_TZ);
}

// How long after a member's hour their digest may still go out. Long enough to
// ride out a few missed ticks; short enough that a notification arriving in the
// evening waits for tomorrow's digest instead of sending one at night.
export const DIGEST_SEND_WINDOW_MS = 2 * 3_600_000;

/** Due at `hourEt` today and still inside the send window. */
export function inDigestWindow(
  freq: DigestFrequency,
  now: Date,
  hourEt: number,
  sendWeekday = 1,
): boolean {
  if (!digestDue(freq, now, hourEt, sendWeekday)) return false;
  const { year, month, day } = getZonedParts(now, APPLICATION_TZ);
  const opens = zonedWallTimeUtc(year, month, day, hourEt, 0, APPLICATION_TZ);
  return now.getTime() < opens.getTime() + DIGEST_SEND_WINDOW_MS;
}

/** The ET calendar day, "yyyy-mm-dd": one digest per member per day. */
export function etDay(now: Date): string {
  const { year, month, day } = getZonedParts(now, APPLICATION_TZ);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function digestDedupKey(freq: DigestFrequency, userId: string, now: Date): string {
  return `digest:${freq}:${userId}:${etDay(now)}`;
}

function relativeTime(from: Date, to: Date): string {
  const hours = Math.max(0, Math.round((to.getTime() - from.getTime()) / 3_600_000));
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export type DigestRow = {
  eventType: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: Date;
};

export type DigestArgs = {
  firstName: string;
  now: Date;
  rows: DigestRow[];
  frequency?: DigestFrequency;
};

const OTHER_AREA = "Other";
const AREA_DOT_COLORS = [
  MEMBER_COLORS.accent,
  MEMBER_COLORS.teal,
  MEMBER_COLORS.muted,
  MEMBER_COLORS.grey,
];

function groupByArea(rows: DigestRow[]): Map<string, DigestRow[]> {
  const byArea = new Map<string, DigestRow[]>();
  for (const row of rows) {
    const def: EventDef | undefined = EVENT_TYPES[row.eventType as keyof typeof EVENT_TYPES];
    const area = def?.area ?? OTHER_AREA;
    const list = byArea.get(area) ?? [];
    list.push(row);
    byArea.set(area, list);
  }
  return byArea;
}

function absolute(link: string | null, base: string): string | null {
  if (!link) return null;
  if (/^https?:\/\//.test(link)) return link;
  return `${base}${link.startsWith("/") ? "" : "/"}${link}`;
}

export function digestHeadline(n: number, frequency: DigestFrequency = "Daily"): string {
  const period = frequency === "Weekly" ? "last week" : "yesterday";
  return `${n} update${n === 1 ? "" : "s"} since ${period}`;
}

function itemHtml(r: DigestRow, base: string, now: Date): string {
  const href = absolute(r.link, base);
  const safeTitle = escapeHtml(r.title);
  const title = href
    ? `<a href="${escapeHtml(href)}" class="mf-fg" style="color:${MEMBER_COLORS.fg};text-decoration:none;">${safeTitle}</a>`
    : safeTitle;
  const detail = r.body
    ? `<div class="mf-grey" style="font-size:14px;line-height:21px;color:${MEMBER_COLORS.grey};">${escapeHtml(r.body.slice(0, 120))}</div>`
    : "";
  return `<tr><td class="mf-outline" style="padding:8px 0;border-top:1px solid ${MEMBER_COLORS.well};"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td valign="top"><div class="mf-fg" style="font-size:15px;line-height:22px;font-weight:700;color:${MEMBER_COLORS.fg};">${title}</div>${detail}</td><td valign="top" align="right" width="72" class="mf-muted" style="width:72px;padding-left:12px;font-size:12px;line-height:22px;color:${MEMBER_COLORS.muted};white-space:nowrap;">${relativeTime(r.createdAt, now)}</td></tr></table></td></tr>`;
}

// Titles and bodies carry user-authored text (task titles, comment snippets, partner names), so they are escaped.
function sectionsHtml(args: DigestArgs, base: string): string {
  return [...groupByArea(args.rows).entries()]
    .map(([area, rows], i) => {
      const dot = AREA_DOT_COLORS[i % AREA_DOT_COLORS.length];
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="mf-outline" style="margin:0 0 16px;border:1px solid ${MEMBER_COLORS.border};border-radius:10px;"><tr><td style="padding:12px 16px;"><div style="margin:0 0 4px;"><span style="color:${dot};font-size:14px;">&#9679;</span>&nbsp;${smallLabel(area, MEMBER_COLORS.muted, "span")}</div><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${rows.map((r) => itemHtml(r, base, args.now)).join("\n")}</table></td></tr></table>`;
    })
    .join("\n");
}

// No em dash, per the house copy style.
export function digestSubject(n: number): string {
  return `Your DALI digest: ${n} update${n === 1 ? "" : "s"}`;
}

function digestText(args: DigestArgs, base: string): string {
  const parts = [digestHeadline(args.rows.length, args.frequency)];
  for (const [area, rows] of groupByArea(args.rows)) {
    const lines = rows.map((r) => {
      const href = absolute(r.link, base);
      return `- ${r.title}${r.body ? `: ${r.body.slice(0, 120)}` : ""}${href ? `\n  ${href}` : ""}`;
    });
    parts.push(`${area}\n${lines.join("\n")}`);
  }
  parts.push(`Open notifications: ${base}/notifications`);
  parts.push(footerText(`${base}${DEFAULT_SETTINGS_PATH}`));
  return parts.join("\n\n");
}

export function renderDigestEmailDocument(args: DigestArgs): {
  subject: string;
  html: string;
  text: string;
} {
  const base = getFrontendUrl();
  const n = args.rows.length;
  return {
    subject: digestSubject(n),
    html: renderMemberFrame({
      headline: digestHeadline(n, args.frequency),
      contentHtml: `${sectionsHtml(args, base)}\n<div style="margin:8px 0 0;">${primaryButton({ href: `${base}/notifications`, label: "Open notifications" })}</div>`,
      preheader: `${n} update${n === 1 ? "" : "s"} waiting on DALI OS`,
      baseUrl: base,
      blocksSeed: `digest.${args.frequency}`,
    }),
    text: digestText(args, base),
  };
}

export async function runDigest(
  freq: DigestFrequency,
  now: Date,
  schedule: DigestSchedule,
): Promise<JobResult> {
  const prefs = await prisma.notificationPreference.findMany({
    where: { digestFrequency: freq },
    select: { userId: true, eventType: true },
  });
  if (prefs.length === 0) return { items: 0, note: "no subscribers" };

  const wantedByUser = new Map<string, Set<string>>();
  for (const p of prefs) {
    const set = wantedByUser.get(p.userId) ?? new Set<string>();
    set.add(p.eventType);
    wantedByUser.set(p.userId, set);
  }

  const users = await prisma.user.findMany({
    where: { id: { in: [...wantedByUser.keys()] } },
    select: {
      id: true,
      firstName: true,
      email: true,
      daliEmail: true,
      dartmouthEmail: true,
      personalEmail: true,
      digestHourEt: true,
    },
  });
  const due = users.filter((u) =>
    inDigestWindow(freq, now, u.digestHourEt ?? schedule.sendHourEt, schedule.sendWeekday),
  );
  if (due.length === 0) return { items: 0, note: "not due" };

  // The outbox row is the per-member "sent today" cursor. Checking it before
  // claiming rows matters: claiming and then hitting the dedup key would mark
  // rows emailed that never went out.
  const keyByUser = new Map(due.map((u) => [u.id, digestDedupKey(freq, u.id, now)]));
  const alreadySent = new Set(
    (
      await prisma.outboundMessage.findMany({
        where: { channel: "email", dedupKey: { in: [...keyByUser.values()] } },
        select: { dedupKey: true },
      })
    ).map((m) => m.dedupKey),
  );
  const pending = due.filter((u) => !alreadySent.has(keyByUser.get(u.id)!));
  if (pending.length === 0) return { items: 0, note: "already sent" };

  const rows = await prisma.notification.findMany({
    where: {
      recipientUserId: { in: pending.map((u) => u.id) },
      emailedAt: null,
      readAt: null,
      createdAt: { gte: new Date(now.getTime() - WINDOW_MS[freq]) },
      ...NOT_CANCELLED_MEETING,
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      recipientUserId: true,
      eventType: true,
      title: true,
      body: true,
      link: true,
      createdAt: true,
    },
  });
  const matched = rows.filter((r) => wantedByUser.get(r.recipientUserId)?.has(r.eventType));
  if (matched.length === 0) return { items: 0, note: "nothing unread" };

  const failures = jobFailures(`notification-digest-${freq.toLowerCase()}`);
  const enqueuedIds: Array<string | null> = [];
  let sent = 0;
  let noEmail = 0;
  for (const user of pending) {
    const userId = user.id;
    const userRows = matched.filter((r) => r.recipientUserId === userId);
    if (userRows.length === 0) continue;
    const to = user.email ?? user.daliEmail ?? user.dartmouthEmail ?? user.personalEmail;
    if (!to) {
      noEmail += 1;
      continue;
    }

    const digestArgs = { firstName: user.firstName, now, rows: userRows, frequency: freq };
    const { subject, html, text } = renderDigestEmailDocument(digestArgs);
    try {
      // Mark-and-enqueue atomically: rows can't be marked without the digest
      // being queued, nor queued without the rows being marked.
      const id = await prisma.$transaction(async (tx) => {
        await tx.notification.updateMany({
          where: { id: { in: userRows.map((r) => r.id) } },
          data: { emailedAt: now },
        });
        const enq = await enqueueOutbound(
          {
            channel: "email",
            purpose: "General",
            dedupKey: keyByUser.get(userId)!,
            target: to,
            recipientUserId: userId,
            subject,
            bodyHtml: html,
            bodyText: text,
            eventType: `digest.${freq.toLowerCase()}`,
          },
          tx,
        );
        return enq.id;
      });
      if (id) {
        enqueuedIds.push(id);
        sent += 1;
      }
    } catch (err) {
      failures.record(`user ${userId}`, err);
    }
  }

  await drainNow(enqueuedIds);
  return {
    items: sent,
    ...failures.result(),
    ...(noEmail > 0 ? { note: `${noEmail} skipped: no email address` } : {}),
  };
}

export async function runDailyDigest({ now, settings }: JobContext): Promise<JobResult> {
  return runDigest("Daily", now, { sendHourEt: settings.sendHourEt });
}

export async function runWeeklyDigest({ now, settings }: JobContext): Promise<JobResult> {
  return runDigest("Weekly", now, {
    sendHourEt: settings.sendHourEt,
    sendWeekday: settings.sendWeekday,
  });
}
