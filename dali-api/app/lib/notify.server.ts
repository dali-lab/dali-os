// Central notification dispatcher — the single write path for member-facing
// notifications. Resolves each recipient's channels (in-app, instant email,
// Slack DM) from NotificationPreference rows with registry defaults
// (app/lib/notification-events.ts), writes Notification rows in one bulk
// insert, then delivers the outbound channels best-effort: the in-app write
// is the only step allowed to throw, so callers keep their existing
// fire-and-forget conventions and an email/Slack hiccup never loses the
// in-app row.
//
// Works identically from a request or a background job — nothing here reads
// request state (Gmail token comes from the DB, URLs from env).

import { prisma } from "~/lib/db.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { getAppEnv, getFrontendUrl } from "~/lib/app-env";
import { slackSendAllowed } from "~/slack/lib/send-gate";
import { renderMemberEmail } from "~/email/lib/layout.server";
import { slackConfigured } from "~/slack/lib/slack-client";
import { publishNotificationChange } from "~/lib/notify-stream.server";
import {
  EVENT_TYPES,
  defaultEmailFor,
  type Audience,
  type EventDef,
  type EventType,
} from "~/lib/notification-events";
import { notificationSettingsPath } from "~/lib/notification-audience";
import {
  isNotificationCopyKey,
  notificationCopyDef,
  type NotificationCopyKey,
} from "~/email/lib/notification-copy";
import type {
  MemberEmailDetail,
  MemberEmailLink,
  MemberEmailQuote,
} from "~/email/lib/member-email";
import { interpolateVars } from "~/lib/template-variables";
import {
  renderNotificationCopy,
  resolveNotificationCopy,
} from "~/email/lib/notification-render.server";
import type { NotificationKind } from "~/generated/prisma/client";

export type NotifyMessage = {
  // Optional now: a call site that passes `vars` lets the template supply the
  // title, which is what makes the wording operator-editable. Passing `title`
  // explicitly still wins, for copy authored per send (announcements).
  title?: string;
  body?: string | null;
  // Which entry in app/email/lib/notification-copy.ts writes this message.
  // Defaults to the eventType, which is the key for every event carrying exactly
  // one message; events that say several different things (a cancelled occurrence
  // vs a cancelled series) name the one they mean.
  copyKey?: NotificationCopyKey;
  // Values for the template's {{tokens}}, already formatted — the call site owns
  // how a time reads, because only it knows the recipient's timezone.
  vars?: Record<string, string>;
  bodyHtml?: string | null; // sanitized rich HTML for the email channel only
  link?: string | null; // app-relative; email/Slack renderers absolutize
  linkLabel?: string | null; // overrides the email CTA button label
  // Email-only blocks of the member frame; each renders only when set.
  details?: readonly MemberEmailDetail[] | null;
  quote?: MemberEmailQuote | null;
  secondaryLink?: MemberEmailLink | null;
  isTodo?: boolean;
  dueAt?: Date | null;
  formId?: string | null;
  scheduledMeetingId?: string | null;
  // The occurrence (ORIGINAL start) scheduledMeetingId refers to — set on
  // meeting.record_prompt so the desktop feed can resolve the occurrence's
  // note and video link (see api.notifications.ts). Distinct from dueAt,
  // which on meeting.reminder carries the EFFECTIVE start instead.
  occurrenceStart?: Date | null;
  interviewAssignmentId?: string | null;
  memberClassId?: string | null;
  termId?: string | null;
  sourceGroupId?: string | null;
  // The ScheduledAnnouncement record this fan-out belongs to.
  announcementId?: string | null;
  kind?: NotificationKind; // rare override of the registry kind
  // Opt-in idempotency key. When set, the in-app row claims (recipientUserId,
  // dedupKey) — a re-fired notify() with the same key no-ops instead of
  // duplicating — and the email/Slack channels ride the outbox with a derived
  // forever key. Null/omitted → today's behavior (always delivers).
  dedupKey?: string | null;
  // RFC 5545 payload attached on the instant-email channel only (calendar
  // invite/cancel). Never persisted — the Notification row doesn't carry it.
  ics?: string | null;
  // Email-only: also deliver to the recipient's Dartmouth address in the same
  // message (announcement composer toggle). Never persisted on the row.
  ccDartmouth?: boolean;
};

export type NotifyRecipient = { userId: string } & Partial<NotifyMessage>;

export type NotifyResult = { inApp: number; emailed: number; slackDmed: number };

// Slack DMs are prod-only: the staging DB is restored from a prod snapshot
// on every deploy, so real members' Slack ids live there and a staging job
// would DM real people. (Email needs no gate here — sendEmail() itself skips
// on dev and redirects on staging.)
function audienceOf(user: {
  daliMember: { id: string } | null;
  partnerContact: { id: string } | null;
}): Audience {
  if (user.daliMember) return "member";
  return user.partnerContact ? "partner" : "portal";
}

export function absoluteLink(link: string | null | undefined): string | null {
  if (!link) return null;
  if (/^https?:\/\//.test(link)) return link;
  return `${getFrontendUrl()}${link.startsWith("/") ? "" : "/"}${link}`;
}

function slackDmText(args: { title: string; body?: string | null; link?: string | null }): string {
  const lines = [`*${args.title}*`];
  if (args.body) lines.push(args.body);
  if (args.link) lines.push(`<${args.link}|Open in DALI OS>`);
  return lines.join("\n");
}

export async function notify(args: {
  eventType: EventType;
  createdByUserId?: string | null;
  message: NotifyMessage;
  recipients: NotifyRecipient[];
}): Promise<NotifyResult> {
  // Widen to EventDef: the `as const` registry narrows each entry, dropping
  // optional props from entries that omit them.
  const def: EventDef = EVENT_TYPES[args.eventType];

  // Dedupe by userId — first occurrence wins (per-recipient overrides are
  // built by the caller, duplicates are caller bugs we absorb).
  const byUser = new Map<string, NotifyRecipient>();
  for (const r of args.recipients) {
    if (!byUser.has(r.userId)) byUser.set(r.userId, r);
  }
  if (byUser.size === 0) return { inApp: 0, emailed: 0, slackDmed: 0 };
  const userIds = [...byUser.keys()];

  const [prefRows, users] = await Promise.all([
    prisma.notificationPreference.findMany({
      where: { userId: { in: userIds }, eventType: args.eventType },
    }),
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        firstName: true,
        email: true,
        daliEmail: true,
        dartmouthEmail: true,
        personalEmail: true,
        netId: true,
        slackUserId: true,
        daliMember: { select: { id: true } },
        partnerContact: { select: { id: true } },
      },
    }),
  ]);
  const prefByUser = new Map(prefRows.map((p) => [p.userId, p]));
  const userById = new Map(users.map((u) => [u.id, u]));

  type Resolved = {
    recipient: NotifyRecipient;
    user: (typeof users)[number];
    audience: Audience;
    inApp: boolean;
    instantEmail: boolean;
    slackDm: boolean;
  };
  let resolved: Resolved[] = [];
  for (const [userId, recipient] of byUser) {
    const user = userById.get(userId);
    if (!user) continue; // stale id — nothing sensible to deliver
    const pref = prefByUser.get(userId);
    const audience = audienceOf(user);
    const email = def.externalEmail
      ? "Off"
      : (pref?.digestFrequency ?? defaultEmailFor(def, audience));
    // A digest subscription implies the in-app row: digests are built from
    // unread Notification rows, so "in-app off + daily digest" would
    // otherwise deliver nothing at all.
    const digestSelected = email === "Daily" || email === "Weekly";
    resolved.push({
      recipient,
      user,
      audience,
      inApp:
        def.lockedInApp || digestSelected ? true : (pref?.inApp ?? def.defaults.inApp),
      instantEmail: email === "Instant",
      slackDm: pref?.slackDm ?? def.defaults.slackDm,
    });
  }

  // Which template each recipient's copy comes from. Usually one for the whole
  // call; resolved as a set so a per-recipient override costs no extra query.
  const copyKeyFor = (r: NotifyRecipient): NotificationCopyKey | null => {
    const explicit = r.copyKey ?? args.message.copyKey;
    if (explicit) return explicit;
    // Every single-message event names its template after itself.
    return isNotificationCopyKey(args.eventType) ? args.eventType : null;
  };
  const copyByKey = await resolveNotificationCopy(
    [...byUser.values()].map(copyKeyFor).filter((k): k is NotificationCopyKey => k !== null),
  );
  const renderedFor = (r: NotifyRecipient) => {
    const key = copyKeyFor(r);
    if (!key) return { subject: null, body: null };
    return renderNotificationCopy(copyByKey.get(key), {
      ...(args.message.vars ?? {}),
      ...(r.vars ?? {}),
    });
  };

  // Everything merged() returns is written to the Notification row — channel
  // extras (ics) resolve separately.
  const merged = (r: NotifyRecipient) => {
    const rendered = renderedFor(r);
    return {
    // Explicit beats template beats empty. The template is what an operator
    // edits; an explicit value is copy the caller authored or composed per
    // recipient, and must not be overwritten.
    title: r.title ?? args.message.title ?? rendered.subject ?? "",
    body: r.body ?? args.message.body ?? rendered.body ?? null,
    link: r.link ?? args.message.link ?? null,
    isTodo: r.isTodo ?? args.message.isTodo ?? false,
    dueAt: r.dueAt ?? args.message.dueAt ?? null,
    formId: r.formId ?? args.message.formId ?? null,
    scheduledMeetingId: r.scheduledMeetingId ?? args.message.scheduledMeetingId ?? null,
    occurrenceStart: r.occurrenceStart ?? args.message.occurrenceStart ?? null,
    interviewAssignmentId: r.interviewAssignmentId ?? args.message.interviewAssignmentId ?? null,
    memberClassId: r.memberClassId ?? args.message.memberClassId ?? null,
    termId: r.termId ?? args.message.termId ?? null,
    sourceGroupId: r.sourceGroupId ?? args.message.sourceGroupId ?? null,
    announcementId: r.announcementId ?? args.message.announcementId ?? null,
    kind: r.kind ?? args.message.kind ?? def.kind,
    };
  };
  const icsFor = (r: NotifyRecipient) => r.ics ?? args.message.ics ?? null;
  // Email-only channel extras (like ics): resolved per-recipient, never written
  // to the Notification row.
  const bodyHtmlFor = (r: NotifyRecipient) => r.bodyHtml ?? args.message.bodyHtml ?? null;
  const linkLabelFor = (r: NotifyRecipient) => r.linkLabel ?? args.message.linkLabel ?? null;
  const frameBlocksFor = (r: NotifyRecipient) => {
    const key = copyKeyFor(r);
    const copyDef = key ? notificationCopyDef(key) : null;
    const vars = { ...(args.message.vars ?? {}), ...(r.vars ?? {}) };
    const fill = (text: string) => interpolateVars(text, vars);
    return {
      details:
        r.details ??
        args.message.details ??
        copyDef?.details?.map((d) => ({ label: d.label, value: fill(d.value) })) ??
        null,
      quote:
        r.quote ??
        args.message.quote ??
        (copyDef?.quote
          ? { ...copyDef.quote, text: fill(copyDef.quote.text), by: copyDef.quote.by && fill(copyDef.quote.by) }
          : null),
      secondaryLink: r.secondaryLink ?? args.message.secondaryLink ?? null,
    };
  };
  const ccDartmouthFor = (r: NotifyRecipient) => r.ccDartmouth ?? args.message.ccDartmouth ?? false;
  const dedupKeyFor = (r: NotifyRecipient) => r.dedupKey ?? args.message.dedupKey ?? null;
  // The title is always the email subject; for announcements that carry a body
  // the in-body title heading is redundant, so drop it (a body-less
  // announcement still shows it, so the email is never empty).
  const isAnnouncement = args.eventType === "announcement";

  // Coalescing (best-effort, opt-in per event): a recipient with a row for this
  // event+link inside the window gets the new activity merged into it instead
  // of a second row. Only the in-app row re-surfaces; email/Slack stay
  // suppressed to one per window. A merge-write failure must not lose the row already shown.
  if (def.coalesceWindowMs && resolved.length > 0) {
    const since = new Date(Date.now() - def.coalesceWindowMs);
    const kept: Resolved[] = [];
    const mergedInto: string[] = [];
    const links = [
      ...new Set(resolved.map((r) => merged(r.recipient).link).filter((l): l is string => !!l)),
    ];
    const recentByKey = new Map<string, { id: string; coalesceCount: number }>();
    if (links.length > 0) {
      const recentRows = await prisma.notification.findMany({
        where: {
          recipientUserId: { in: resolved.map((r) => r.user.id) },
          eventType: args.eventType,
          link: { in: links },
          createdAt: { gte: since },
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, recipientUserId: true, link: true, coalesceCount: true },
      });
      for (const row of recentRows) {
        const key = `${row.recipientUserId}|${row.link}`;
        if (!recentByKey.has(key)) recentByKey.set(key, row);
      }
    }
    for (const r of resolved) {
      const m = merged(r.recipient);
      if (m.link) {
        const recent = recentByKey.get(`${r.user.id}|${m.link}`);
        if (recent) {
          const count = recent.coalesceCount + 1;
          const summary =
            def.coalesceNoun && count > 1
              ? `${count} new ${def.coalesceNoun}s${m.body ? ` · latest: ${m.body}` : ""}`
              : m.body;
          await prisma.notification
            .update({
              where: { id: recent.id },
              data: {
                title: m.title,
                body: summary,
                createdByUserId: args.createdByUserId ?? null,
                readAt: null,
                createdAt: new Date(),
                coalesceCount: { increment: 1 },
              },
            })
            .catch((err) => console.error("[notify] coalesce merge failed:", err));
          mergedInto.push(r.user.id);
          continue;
        }
      }
      kept.push(r);
    }
    resolved = kept;
    // Re-ping streams so a re-surfaced row reaches the desktop app / bell
    // without waiting for the sync backstop, same as a fresh insert.
    if (mergedInto.length > 0) publishNotificationChange(mergedInto);
  }

  // In-app: keyed recipients claim (recipientUserId, dedupKey) via ON CONFLICT DO NOTHING,
  // so a re-fire no-ops per recipient instead of aborting the batch.
  const inAppTargets = resolved.filter((r) => r.inApp);
  const rows: { id: string; recipientUserId: string }[] = [];

  const unkeyed = inAppTargets.filter((r) => !dedupKeyFor(r.recipient));
  if (unkeyed.length > 0) {
    const created = await prisma.notification.createManyAndReturn({
      data: unkeyed.map((r) => ({
        recipientUserId: r.user.id,
        createdByUserId: args.createdByUserId ?? null,
        eventType: args.eventType,
        ...merged(r.recipient),
      })),
      select: { id: true, recipientUserId: true },
    });
    rows.push(...created);
  }

  const keyed = inAppTargets.filter((r) => dedupKeyFor(r.recipient));
  if (keyed.length > 0) {
    const created = await prisma.notification.createManyAndReturn({
      data: keyed.map((r) => ({
        recipientUserId: r.user.id,
        createdByUserId: args.createdByUserId ?? null,
        eventType: args.eventType,
        dedupKey: dedupKeyFor(r.recipient),
        ...merged(r.recipient),
      })),
      skipDuplicates: true,
      select: { id: true, recipientUserId: true },
    });
    rows.push(...created);
  }

  const rowIdByUser = new Map(rows.map((row) => [row.recipientUserId, row.id]));

  // Ping open notification streams (desktop app) so new rows surface without
  // waiting for the stream's sync backstop. In-memory, never throws.
  if (rows.length > 0) {
    publishNotificationChange(rows.map((row) => row.recipientUserId));
  }

  // A deduped in-app row still gets the email or Slack it never got, so a retry after a
  // failed enqueue sends them; the row's own sent marks outlive pruned outbox keys.
  const alreadyEmailed = new Set<string>();
  const alreadyDmed = new Set<string>();
  const dedupedInApp = keyed.filter((r) => !rowIdByUser.has(r.user.id));
  if (dedupedInApp.length > 0) {
    const existing = await prisma.notification.findMany({
      where: {
        OR: dedupedInApp.map((r) => ({ recipientUserId: r.user.id, dedupKey: dedupKeyFor(r.recipient) })),
      },
      select: { id: true, recipientUserId: true, emailedAt: true, slackDmAt: true },
    });
    for (const row of existing) {
      rowIdByUser.set(row.recipientUserId, row.id);
      if (row.emailedAt) alreadyEmailed.add(row.recipientUserId);
      if (row.slackDmAt) alreadyDmed.add(row.recipientUserId);
    }
  }

  // Outbound (email + Slack DM) → the outbox. Enqueue is the claim; drainNow at
  // the end attempts them inline so interactive sends still land in the request.
  const enqueuedIds: Array<string | null> = [];

  let emailed = 0;
  for (const r of resolved.filter((x) => x.instantEmail && !alreadyEmailed.has(x.user.id))) {
    // User.email is the address the member chose to be reached at; the rest is
    // education's recipientEmail() chain, whose netId fallback only fires for portal students. ccDartmouth delivers
    // to both work addresses in one comma-joined To:.
    const dartmouth =
      r.user.dartmouthEmail ?? (r.user.netId ? `${r.user.netId}@dartmouth.edu` : null);
    const to = ccDartmouthFor(r.recipient)
      ? Array.from(new Set([r.user.daliEmail, dartmouth].filter(Boolean))).join(", ") || null
      : (r.user.email ??
        r.user.daliEmail ??
        r.user.dartmouthEmail ??
        r.user.personalEmail ??
        (r.user.netId ? `${r.user.netId}@dartmouth.edu` : null));
    if (!to) continue;
    const m = merged(r.recipient);
    const bodyHtml = bodyHtmlFor(r.recipient);
    const key = dedupKeyFor(r.recipient);
    const { secondaryLink, ...frameBlocks } = frameBlocksFor(r.recipient);
    const rendered = await renderMemberEmail({
      title: m.title,
      body: m.body,
      bodyHtml,
      link: absoluteLink(m.link),
      linkLabel: linkLabelFor(r.recipient),
      ...frameBlocks,
      secondaryLink: secondaryLink && { ...secondaryLink, href: absoluteLink(secondaryLink.href) ?? secondaryLink.href },
      titleInBody: !(isAnnouncement && (bodyHtml || m.body)),
      settingsPath: notificationSettingsPath(r.audience),
      blocksSeed: args.eventType,
    });
    const enq = await enqueueOutbound({
      channel: "email",
      purpose: "General",
      dedupKey: key ? `notif:${key}:${r.user.id}:email` : null,
      target: to,
      recipientUserId: r.user.id,
      notificationId: rowIdByUser.get(r.user.id) ?? null,
      subject: m.title,
      bodyHtml: rendered.html,
      bodyText: rendered.text,
      ics: icsFor(r.recipient),
      eventType: args.eventType,
      createdByUserId: args.createdByUserId ?? null,
    });
    if (!enq.deduped) {
      enqueuedIds.push(enq.id);
      emailed += 1;
    }
  }

  let slackDmed = 0;
  const dmTargets = resolved.filter((r) => r.slackDm && r.user.slackUserId && !alreadyDmed.has(r.user.id));
  if (slackConfigured() && slackSendAllowed()) {
    for (const r of dmTargets) {
      const m = merged(r.recipient);
      const key = dedupKeyFor(r.recipient);
      const enq = await enqueueOutbound({
        channel: "slack_dm",
        dedupKey: key ? `notif:${key}:${r.user.id}:slack` : null,
        target: r.user.slackUserId!,
        recipientUserId: r.user.id,
        notificationId: rowIdByUser.get(r.user.id) ?? null,
        slackText: slackDmText({ title: m.title, body: m.body, link: absoluteLink(m.link) }),
        eventType: args.eventType,
        createdByUserId: args.createdByUserId ?? null,
      });
      if (!enq.deduped) {
        enqueuedIds.push(enq.id);
        slackDmed += 1;
      }
    }
  } else if (!slackSendAllowed() && dmTargets.length > 0) {
    console.info(
      `[slack-dm:${getAppEnv()}] skipped ${dmTargets.length} DM(s) for ${args.eventType} (prod-only; set NOTIFY_SLACK_DM_OVERRIDE=1 to test)`,
    );
  } else if (dmTargets.length > 0) {
    console.warn(
      `[slack-dm:${getAppEnv()}] dropped ${dmTargets.length} DM(s) for ${args.eventType}: SLACK_BOT_TOKEN is not set`,
    );
  }

  await drainNow(enqueuedIds);
  return { inApp: rows.length, emailed, slackDmed };
}
