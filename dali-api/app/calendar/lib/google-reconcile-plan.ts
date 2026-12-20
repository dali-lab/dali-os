import { APPLICATION_TZ, fromWallClock, toWallClock } from "~/lib/timezone";
import {
  buildRule,
  expandOccurrences,
  ownsGoogleEvent,
  rruleUntilBasic,
  rruleWithUntil,
  type OccurrenceException,
} from "~/calendar/lib/meeting-occurrences";
import type { GoogleEventView } from "~/calendar/lib/google-event-reads.server";

export function pruneOptional(optionalUserIds: Iterable<string>, participantUserIds: string[], organizerId: string): string[] {
  const invited = new Set(participantUserIds);
  return [...new Set(optionalUserIds)].filter((id) => invited.has(id) && id !== organizerId);
}

export type Snapshot = { startIso: string | null; durationMinutes: number; rule: string | null; title: string };

export type PlanMeeting = {
  id: string;
  organizerId: string;
  title: string;
  selectedAt: Date | null;
  durationMinutes: number;
  recurrenceRule: string | null;
  status: "Searching" | "Confirmed" | "Cancelled";
  cancelReason: "Stopped" | "Folded" | "DeletedInGoogle" | "CancelledInDali" | null;
  googleEventOrigin: "Created" | "Tracked" | null;
  externalEventId: string | null;
  iCalUID: string | null;
  participantUserIds: string[];
  optionalUserIds: string[];
  googleOptionalSynced: string[] | null;
  googleAddedUserIds: string[];
  googleOrganizerEmail: string | null;
  organizerCalendarLinkId: string | null;
  organizerCalendarId: string | null;
  googleSnapshot: Snapshot | null;
  googlePushPending: boolean;
  exceptions: OccurrenceException[];
};

export type FoldChild = {
  id: string;
  externalEventId: string | null;
  selectedAt: Date | null;
  durationMinutes: number;
  recurrenceRule: string | null;
  googleGone: boolean;
  hasLiveChild: boolean;
  keys: number[];
};

export type PlanContext = {
  usersByEmail: Map<string, string>;
  dataKeys: Set<number>;
  knownExternalIds: Set<string>;
  children?: FoldChild[];
  ownKeys?: Set<number>;
};

export type DiscoveredSplit = GoogleEventView & { source: { linkId: string; calendarId: string } };

export type CopyRead = { linkId: string; master: GoogleEventView; instances: GoogleEventView[] };

export type GoogleReadResult =
  | {
      ok: true;
      organizerCopy: CopyRead | null;
      otherCopies: CopyRead[];
      organizerState: "read" | "not_found" | "unreadable";
      splits: DiscoveredSplit[];
      windowStart: Date;
      windowEnd: Date;
    }
  | { ok: false; error: string };

export type ContinuationSpec = {
  externalEventId: string;
  iCalUID: string | null;
  selectedAt: Date;
  durationMinutes: number;
  recurrenceRule: string;
  title: string;
  googleOrganizerEmail: string | null;
};

export type ReconcileWrite =
  | { kind: "exception"; originalStart: Date; overrideStart: Date | null; overrideDurationMin: number | null; cancelled: boolean }
  | { kind: "clear_exception"; originalStart: Date }
  | { kind: "fields"; data: { title?: string; googleOrganizerEmail?: string; recurrenceRule?: string } }
  | { kind: "restart_in_place"; selectedAt: Date; durationMinutes: number; recurrenceRule: string; from: Date; shiftMs: number }
  | { kind: "continue"; cut: Date; parentRule: string | null; continuation: ContinuationSpec; shiftMs: number }
  | { kind: "adopt"; parentExternalId: string; cut: Date; parentRule: string | null; continuation: ContinuationSpec; shiftMs: number }
  | { kind: "fold"; childId: string; unshiftMs: number; parentRule: string; childExternalId: string | null; start: Date; end: Date }
  | { kind: "guests"; add: string[]; remove: string[] }
  | { kind: "optional"; optionalUserIds: string[]; synced: string[]; conflict: boolean }
  | { kind: "cancel"; reason: "DeletedInGoogle" }
  | { kind: "reopen" }
  | { kind: "sync_state"; snapshot: Snapshot | null; updated: string | null; etag: string | null; pushPending: boolean };

export type ReconcileNotice = "cancelled_in_google" | "google_conflict" | "delete_unconfirmed";

export type ReconcilePlan = { writes: ReconcileWrite[]; notices: ReconcileNotice[]; skipped: string[] };

const MIN = 60_000;
const DAY = 24 * 3_600_000;
const FUTURE_SPAN_MS = 5 * 365 * DAY;
const ONE_OFF_MATCH_MS = 12 * 3_600_000;
const KEY_TOLERANCE_MS = MIN;

export function rruleLine(recurrence: string[]): string | null {
  const line = recurrence.find((l) => /^RRULE:/i.test(l.trim()));
  return line ? line.trim().replace(/^RRULE:/i, "") : null;
}

export function exdatesOf(recurrence: string[]): Date[] {
  const out: Date[] = [];
  for (const raw of recurrence) {
    const m = /^EXDATE((?:;[^:]+)*):(.+)$/i.exec(raw.trim());
    if (!m) continue;
    const tzid = /TZID=([^;:]+)/i.exec(m[1] ?? "")?.[1];
    for (const v of m[2]!.split(",")) {
      const d = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v.trim());
      if (!d) continue;
      const wall = new Date(Date.UTC(+d[1]!, +d[2]! - 1, +d[3]!, +d[4]!, +d[5]!, +d[6]!));
      out.push(d[7] ? wall : fromWallClock(wall, tzid ?? APPLICATION_TZ));
    }
  }
  return out;
}

const hasRdate = (recurrence: string[]) => recurrence.some((l) => /^RDATE/i.test(l.trim()));

const EASTERN_ZONES = new Set([APPLICATION_TZ, "US/Eastern", "America/Toronto", "America/Detroit"]);

function ruleParts(rule: string): Map<string, string> {
  const parts = new Map<string, string>();
  for (const p of rule.split(";")) {
    const [k, v] = p.split("=");
    if (k && v !== undefined) parts.set(k.toUpperCase(), v.toUpperCase());
  }
  return parts;
}

export function normalizeGoogleRule(rule: string, start: Date): { rule: string; last: Date | null } | null {
  const built = buildRule(rule, start);
  if (!built) return null;
  const parts = ruleParts(rule);
  if (parts.has("COUNT")) {
    const all = built.all();
    const last = all[all.length - 1] ?? null;
    if (!last) return null;
    const kept = rule.split(";").filter((p) => !/^(COUNT|UNTIL)=/i.test(p));
    return { rule: [...kept, `UNTIL=${rruleUntilBasic(last)}`].join(";"), last };
  }
  return { rule, last: built.options.until };
}

function lastOccurrence(rule: string, start: Date): Date | null {
  const n = normalizeGoogleRule(rule, start);
  return n?.last ?? null;
}

function phaseOf(parts: Map<string, string>, wall: Date): string {
  const interval = Number(parts.get("INTERVAL") ?? "1");
  if (!(interval > 1)) return "";
  const days = Math.floor(wall.getTime() / DAY);
  const freq = parts.get("FREQ");
  if (freq === "DAILY") return `p${days % interval}`;
  if (freq === "WEEKLY") return `p${Math.floor((days + 3) / 7) % interval}`;
  if (freq === "MONTHLY") return `p${(wall.getUTCFullYear() * 12 + wall.getUTCMonth()) % interval}`;
  return "";
}

export function seriesShape(rule: string, start: Date, durationMinutes: number): string {
  const parts = ruleParts(rule);
  const wall = toWallClock(start, APPLICATION_TZ);
  const bits = [...parts.entries()]
    .filter(([k]) => k !== "UNTIL" && k !== "COUNT")
    .map(([k, v]) => `${k}=${v}`)
    .sort();
  bits.push(`t=${wall.getUTCHours()}:${wall.getUTCMinutes()}`, `d=${durationMinutes}`);
  const freq = parts.get("FREQ");
  if (freq === "WEEKLY" && !parts.has("BYDAY")) bits.push(`dow=${wall.getUTCDay()}`);
  if ((freq === "MONTHLY" || freq === "YEARLY") && !parts.has("BYMONTHDAY") && !parts.has("BYDAY")) {
    bits.push(`dom=${wall.getUTCDate()}`);
  }
  if (freq === "YEARLY" && !parts.has("BYMONTH")) bits.push(`mon=${wall.getUTCMonth()}`);
  bits.push(phaseOf(parts, wall));
  return bits.join("|");
}

function timeKey(rule: string | null, start: Date | null, durationMinutes: number): string {
  if (!start) return "none";
  if (!rule) return `O|${start.toISOString()}|${durationMinutes}`;
  const last = lastOccurrence(rule, start);
  return `S|${seriesShape(rule, start, durationMinutes)}|${last ? last.getTime() : "forever"}`;
}

export const durationOf = (e: GoogleEventView): number | null =>
  e.start && e.end && e.end > e.start ? Math.round((e.end.getTime() - e.start.getTime()) / MIN) : null;

function sameInstant(a: Date, b: Date, tolerance = 0) {
  return Math.abs(a.getTime() - b.getTime()) <= tolerance;
}

function copiesAgree(a: GoogleEventView, b: GoogleEventView): boolean {
  return (
    a.status === b.status &&
    a.start?.getTime() === b.start?.getTime() &&
    a.end?.getTime() === b.end?.getTime() &&
    (a.summary ?? "").trim() === (b.summary ?? "").trim() &&
    (rruleLine(a.recurrence) ?? "") === (rruleLine(b.recurrence) ?? "")
  );
}

function trustedCopy(read: Extract<GoogleReadResult, { ok: true }>): { copy: CopyRead; organizer: boolean } | null {
  if (read.organizerCopy) return { copy: read.organizerCopy, organizer: true };
  const [first, ...rest] = read.otherCopies;
  if (first && rest.some((c) => c.linkId !== first.linkId && copiesAgree(c.master, first.master))) {
    return { copy: first, organizer: false };
  }
  return null;
}

export function unsupportedReason(master: GoogleEventView): string | null {
  if (master.allDay) return "all_day";
  if (hasRdate(master.recurrence)) return "rdate";
  if (rruleLine(master.recurrence) && !(master.timeZone && EASTERN_ZONES.has(master.timeZone))) return "time_zone";
  return null;
}

const SPLIT_SUFFIX = /_R\d{8}(?:T\d{6}Z?)?$/;

export function splitParentId(id: string): string | null {
  return SPLIT_SUFFIX.test(id) ? id.replace(SPLIT_SUFFIX, "") : null;
}

function splitStampDate(id: string): { y: number; m: number; d: number } | null {
  const m = /_R(\d{4})(\d{2})(\d{2})(?:T\d{6}Z?)?$/.exec(id);
  return m ? { y: +m[1]!, m: +m[2]!, d: +m[3]! } : null;
}

function cutForStamp(rule: string, start: Date, stamp: { y: number; m: number; d: number }): Date | null {
  const built = buildRule(rule, start);
  if (!built) return null;
  const target = Date.UTC(stamp.y, stamp.m - 1, stamp.d);
  const candidates = built.between(new Date(start.getTime() - DAY), new Date(start.getTime() + FUTURE_SPAN_MS), true);
  return (
    candidates.find((c) => {
      const w = toWallClock(c, APPLICATION_TZ);
      return Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()) >= target;
    }) ?? null
  );
}

export function planGoogleReconcile(
  meeting: PlanMeeting,
  read: GoogleReadResult,
  ctx: PlanContext,
  now: Date,
): ReconcilePlan {
  const plan: ReconcilePlan = { writes: [], notices: [], skipped: [] };
  if (!read.ok) return plan;
  const trusted = trustedCopy(read);

  if (!trusted) {
    const cancelledSeen = read.otherCopies.some((c) => c.master.status === "cancelled");
    const confirmedSeen = read.otherCopies.some((c) => c.master.status !== "cancelled");
    const gone =
      (read.organizerState === "not_found" && !confirmedSeen) ||
      (read.organizerState !== "read" && cancelledSeen && !confirmedSeen);
    if (gone && meeting.status !== "Cancelled") plan.notices.push("delete_unconfirmed");
    plan.skipped.push("no_trusted_copy");
    return plan;
  }

  const { copy, organizer } = trusted;
  const master = copy.master;
  const created = ownsGoogleEvent(meeting);

  if (master.status === "cancelled") {
    if (meeting.status === "Cancelled") return plan;
    if (!organizer) {
      plan.notices.push("delete_unconfirmed");
      return plan;
    }
    const oneOffLocked =
      !meeting.recurrenceRule &&
      meeting.selectedAt !== null &&
      (meeting.selectedAt <= now || ctx.dataKeys.has(meeting.selectedAt.getTime()));
    if (oneOffLocked) {
      plan.notices.push("delete_unconfirmed");
      return plan;
    }
    plan.writes.push({ kind: "cancel", reason: "DeletedInGoogle" });
    plan.notices.push("cancelled_in_google");
    return plan;
  }

  if (meeting.status === "Cancelled") {
    if (meeting.cancelReason === "DeletedInGoogle" && organizer) {
      plan.writes.push({ kind: "reopen" });
    }
    return plan;
  }

  if (master.organizerEmail && master.organizerEmail !== meeting.googleOrganizerEmail && organizer) {
    plan.writes.push({ kind: "fields", data: { googleOrganizerEmail: master.organizerEmail } });
  }

  const unsupported = unsupportedReason(master);
  if (unsupported) {
    plan.skipped.push(unsupported);
    return plan;
  }

  const rruleText = rruleLine(master.recurrence);
  const gNorm = rruleText && master.start ? normalizeGoogleRule(rruleText, master.start) : null;
  const gDuration = durationOf(master);
  const gTitle = master.summary?.trim() || null;

  let takeTitle = false;
  let takeTime = false;
  let conflict = false;
  let pushPending = false;
  const snap = created ? meeting.googleSnapshot : null;

  const dEffective = effectiveOneOff(meeting);
  const isSeries = Boolean(meeting.recurrenceRule && meeting.selectedAt);
  const seriesCompare = isSeries && gNorm !== null && master.start !== null && gDuration !== null;
  const oneOffCompare = !isSeries && rruleText === null && master.start !== null && gDuration !== null;

  const decide = (googleDiffers: boolean, snapDiffersFromG: boolean, snapDiffersFromD: boolean) => {
    if (!googleDiffers) return { take: false, conflict: false, pending: false };
    if (!created) return { take: true, conflict: false, pending: false };
    const googleChanged = snap === null || snapDiffersFromG;
    const daliChanged = snap !== null && snapDiffersFromD;
    if (googleChanged && daliChanged) return { take: true, conflict: true, pending: false };
    if (googleChanged) return { take: true, conflict: false, pending: false };
    return { take: false, conflict: false, pending: true };
  };

  if (gTitle && gTitle !== meeting.title) {
    const d = decide(true, snap ? snap.title !== gTitle : true, snap ? snap.title !== meeting.title : false);
    takeTitle = d.take;
    conflict ||= d.conflict;
    pushPending ||= d.pending;
  }

  if (seriesCompare || oneOffCompare) {
    const gKey = seriesCompare
      ? timeKey(gNorm!.rule, master.start, gDuration!)
      : timeKey(null, master.start, gDuration!);
    const dKey = seriesCompare
      ? timeKey(meeting.recurrenceRule, meeting.selectedAt, meeting.durationMinutes)
      : timeKey(null, dEffective?.start ?? null, dEffective?.durationMinutes ?? meeting.durationMinutes);
    if (gKey !== dKey) {
      const snapKey = snap
        ? timeKey(snap.rule, snap.startIso ? new Date(snap.startIso) : null, snap.durationMinutes)
        : null;
      const d = decide(true, snapKey !== gKey, snapKey !== dKey);
      takeTime = d.take;
      conflict ||= d.conflict;
      pushPending ||= d.pending;
    }
  }

  if (takeTitle) plan.writes.push({ kind: "fields", data: { title: gTitle! } });

  let seriesChanged = false;
  if (takeTime && seriesCompare) {
    seriesChanged = planSeriesChange(meeting, master, gNorm!, gDuration!, ctx, now, plan);
  }

  const splitOrganizer =
    meeting.googleOrganizerEmail?.toLowerCase() ??
    (organizer && copy.linkId === meeting.organizerCalendarLinkId ? master.organizerEmail : null);
  const adopted = planSplits(meeting, read, ctx, plan, splitOrganizer);
  if (!adopted && gNorm && gDuration !== null && master.start) planFolds(meeting, master.start, gNorm, gDuration, ctx, plan);

  if (!seriesChanged && !adopted) {
    planOccurrences(meeting, copy, master, ctx, now, plan, created, takeTime && oneOffCompare);
  }

  if (organizer && !created) {
    planGuests(meeting, master, ctx, plan);
    planOptional(meeting, master, ctx, plan);
  }

  if (conflict) plan.notices.push("google_conflict");

  const nextSnapshot: Snapshot | null = created
    ? nextSnap({ meeting, master, gNorm, gDuration, gTitle, takeTime, takeTitle, seriesCompare, oneOffCompare, pushPending })
    : null;
  plan.writes.push({
    kind: "sync_state",
    snapshot: nextSnapshot,
    updated: master.updated,
    etag: master.etag,
    pushPending,
  });
  return plan;
}

function effectiveOneOff(m: PlanMeeting): { start: Date; durationMinutes: number } | null {
  if (!m.selectedAt) return null;
  const ex = m.exceptions.find((e) => sameInstant(e.originalStart, m.selectedAt!));
  return {
    start: ex?.overrideStart ?? m.selectedAt,
    durationMinutes: ex?.overrideDurationMin ?? m.durationMinutes,
  };
}

function nextSnap(a: {
  meeting: PlanMeeting;
  master: GoogleEventView;
  gNorm: { rule: string } | null;
  gDuration: number | null;
  gTitle: string | null;
  takeTime: boolean;
  takeTitle: boolean;
  seriesCompare: boolean;
  oneOffCompare: boolean;
  pushPending: boolean;
}): Snapshot | null {
  const prev = a.meeting.googleSnapshot;
  const compared = a.seriesCompare || a.oneOffCompare;
  const timeFromGoogle = compared && (a.takeTime || !a.pushPending);
  const titleFromGoogle = a.gTitle !== null && (a.takeTitle || !a.pushPending);
  if (!prev && !compared && a.gTitle === null) return null;
  return {
    startIso: timeFromGoogle && a.master.start ? a.master.start.toISOString() : (prev?.startIso ?? null),
    durationMinutes: timeFromGoogle && a.gDuration !== null ? a.gDuration : (prev?.durationMinutes ?? a.meeting.durationMinutes),
    rule: timeFromGoogle ? (a.seriesCompare ? a.gNorm!.rule : null) : (prev?.rule ?? null),
    title: titleFromGoogle ? a.gTitle! : (prev?.title ?? a.meeting.title),
  };
}

function planSeriesChange(
  meeting: PlanMeeting,
  master: GoogleEventView,
  gNorm: { rule: string; last: Date | null },
  gDuration: number,
  ctx: PlanContext,
  now: Date,
  plan: ReconcilePlan,
): boolean {
  const start = master.start!;
  const dShape = seriesShape(meeting.recurrenceRule!, meeting.selectedAt!, meeting.durationMinutes);
  const gShape = seriesShape(gNorm.rule, start, gDuration);

  if (dShape === gShape) {
    const lastKept = Math.max(0, ...[...ctx.dataKeys]);
    if (gNorm.last && gNorm.last.getTime() < lastKept) {
      plan.skipped.push("shortens_past_data");
      return false;
    }
    plan.writes.push({ kind: "fields", data: { recurrenceRule: gNorm.rule } });
    return true;
  }

  const dRule = buildRule(meeting.recurrenceRule!, meeting.selectedAt!);
  const gRule = buildRule(gNorm.rule, start);
  if (!dRule || !gRule) {
    plan.skipped.push("rule_unreadable");
    return false;
  }
  const horizon = new Date(now.getTime() + FUTURE_SPAN_MS);
  const firstFuture = dRule.between(now, horizon, false)[0] ?? null;
  const newFirst = gRule.between(firstFuture ? new Date(firstFuture.getTime() - 12 * 3_600_000) : now, horizon, firstFuture !== null)[0];
  if (!newFirst) {
    plan.skipped.push("no_future_occurrence");
    return false;
  }
  const continuation: ContinuationSpec = {
    externalEventId: meeting.externalEventId ?? master.id,
    iCalUID: meeting.iCalUID,
    selectedAt: newFirst,
    durationMinutes: gDuration,
    recurrenceRule: gNorm.rule,
    title: master.summary?.trim() || meeting.title,
    googleOrganizerEmail: master.organizerEmail,
  };
  if (firstFuture && sameInstant(firstFuture, meeting.selectedAt!)) {
    plan.writes.push({
      kind: "restart_in_place",
      selectedAt: newFirst,
      durationMinutes: gDuration,
      recurrenceRule: gNorm.rule,
      from: firstFuture,
      shiftMs: newFirst.getTime() - firstFuture.getTime(),
    });
    return true;
  }
  const cut = firstFuture ?? newFirst;
  plan.writes.push({
    kind: "continue",
    cut,
    parentRule: firstFuture ? rruleWithUntil(meeting.recurrenceRule!, new Date(cut.getTime() - 1000)) : null,
    continuation,
    shiftMs: firstFuture ? newFirst.getTime() - firstFuture.getTime() : 0,
  });
  return true;
}

export type AdoptWrite = Extract<ReconcileWrite, { kind: "adopt" }>;

export function adoptionFor(
  parentExternalId: string,
  parent: { rule: string; start: Date },
  split: GoogleEventView,
  fallbackTitle: string,
): AdoptWrite | null {
  const marked = split.continuation;
  const stamp = marked ? null : splitStampDate(split.id);
  const rule = rruleLine(split.recurrence);
  if ((!stamp && !marked) || !rule || !split.start) return null;
  if (unsupportedReason(split)) return null;
  const norm = normalizeGoogleRule(rule, split.start);
  const duration = durationOf(split);
  if (!norm || duration === null) return null;
  const cut = marked ? marked.cut : (cutForStamp(parent.rule, parent.start, stamp!) ?? split.start);
  const parentEmpty = cut.getTime() <= parent.start.getTime();
  const parentEnd = lastOccurrence(parent.rule, parent.start);
  const parentEnded = parentEnd !== null && parentEnd.getTime() < cut.getTime();
  return {
    kind: "adopt",
    parentExternalId,
    cut,
    parentRule: parentEmpty ? null : parentEnded ? parent.rule : rruleWithUntil(parent.rule, new Date(cut.getTime() - 1000)),
    continuation: {
      externalEventId: split.id,
      iCalUID: split.iCalUID,
      selectedAt: split.start,
      durationMinutes: duration,
      recurrenceRule: norm.rule,
      title: split.summary?.trim() || fallbackTitle,
      googleOrganizerEmail: split.organizerEmail,
    },
    shiftMs: split.start.getTime() - cut.getTime(),
  };
}

function planSplits(
  meeting: PlanMeeting,
  read: Extract<GoogleReadResult, { ok: true }>,
  ctx: PlanContext,
  plan: ReconcilePlan,
  organizerEmail: string | null,
): boolean {
  if (!meeting.externalEventId || !meeting.selectedAt || !meeting.recurrenceRule) return false;
  const lineage = new Map<string, { rule: string; start: Date; durationMinutes: number }>([
    [meeting.externalEventId, { rule: meeting.recurrenceRule, start: meeting.selectedAt, durationMinutes: meeting.durationMinutes }],
  ]);
  const ordered = [...read.splits].sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id));
  let adopted = false;
  for (const split of ordered) {
    const parentId = split.continuation?.parentEventId ?? splitParentId(split.id);
    const parent = parentId ? lineage.get(parentId) : undefined;
    if (!parentId || !parent) continue;
    if (split.status === "cancelled" || ctx.knownExternalIds.has(split.id)) continue;
    if (
      meeting.organizerCalendarLinkId === null ||
      split.source.linkId !== meeting.organizerCalendarLinkId ||
      split.source.calendarId !== (meeting.organizerCalendarId ?? "primary")
    ) {
      plan.skipped.push("split_wrong_calendar");
      continue;
    }
    if (!organizerEmail || split.organizerEmail !== organizerEmail) {
      plan.skipped.push("split_wrong_organizer");
      continue;
    }
    const write = adoptionFor(parentId, parent, split, meeting.title);
    if (!write) continue;
    plan.writes.push(write);
    const spec = write.continuation;
    lineage.set(split.id, { rule: spec.recurrenceRule, start: spec.selectedAt, durationMinutes: spec.durationMinutes });
    adopted = true;
  }
  return adopted;
}

const FOLD_MATCH_MS = 12 * 3_600_000;

function planFolds(
  meeting: PlanMeeting,
  gStart: Date,
  gNorm: { rule: string; last: Date | null },
  gDuration: number,
  ctx: PlanContext,
  plan: ReconcilePlan,
) {
  const children = ctx.children?.filter((c) => c.googleGone) ?? [];
  if (children.length === 0 || !meeting.recurrenceRule || !meeting.selectedAt) return;
  if (seriesShape(meeting.recurrenceRule, meeting.selectedAt, meeting.durationMinutes) !== seriesShape(gNorm.rule, gStart, gDuration)) {
    plan.skipped.push("fold_parent_changed");
    return;
  }
  const rule = buildRule(gNorm.rule, meeting.selectedAt);
  if (!rule) return;
  const ownKeys = ctx.ownKeys ?? new Set<number>();
  for (const child of children) {
    if (child.hasLiveChild || !child.selectedAt || !child.recurrenceRule) {
      plan.skipped.push("fold_not_ready");
      continue;
    }
    const childLast = lastOccurrence(child.recurrenceRule, child.selectedAt);
    if (gNorm.last !== null && (childLast === null || gNorm.last.getTime() < childLast.getTime())) {
      plan.skipped.push("fold_not_covered");
      continue;
    }
    const near = rule
      .between(new Date(child.selectedAt.getTime() - FOLD_MATCH_MS), new Date(child.selectedAt.getTime() + FOLD_MATCH_MS), true)
      .sort((a, b) => Math.abs(a.getTime() - child.selectedAt!.getTime()) - Math.abs(b.getTime() - child.selectedAt!.getTime()))[0];
    if (!near) {
      plan.skipped.push("fold_off_rule");
      continue;
    }
    const unshiftMs = near.getTime() - child.selectedAt.getTime();
    const mapped = child.keys.map((k) => k + unshiftMs);
    if (mapped.some((k) => ownKeys.has(k))) {
      plan.skipped.push("fold_collision");
      continue;
    }
    if (mapped.length > 0) {
      const lo = new Date(Math.min(...mapped) - DAY);
      const hi = new Date(Math.max(...mapped) + DAY);
      const onRule = new Set(rule.between(lo, hi, true).map((d) => d.getTime()));
      if (mapped.some((k) => !onRule.has(k))) {
        plan.skipped.push("fold_off_rule");
        continue;
      }
    }
    plan.writes.push({
      kind: "fold",
      childId: child.id,
      unshiftMs,
      parentRule: gNorm.rule,
      childExternalId: child.externalEventId,
      start: near,
      end: new Date(near.getTime() + child.durationMinutes * MIN),
    });
  }
}

function planOccurrences(
  meeting: PlanMeeting,
  copy: CopyRead,
  master: GoogleEventView,
  ctx: PlanContext,
  now: Date,
  plan: ReconcilePlan,
  created: boolean,
  oneOffMoved: boolean,
) {
  if (!meeting.selectedAt) return;
  const ex = new Map(meeting.exceptions.map((e) => [e.originalStart.getTime(), e]));
  const keyedRaw = expandOccurrences(meeting, [], new Date(0), new Date(now.getTime() + FUTURE_SPAN_MS));
  const oneOff = !meeting.recurrenceRule;
  const gRecurring = rruleLine(master.recurrence) !== null;

  const findKey = (original: Date): Date | null => {
    for (const occ of keyedRaw) if (sameInstant(occ.originalStart, original, KEY_TOLERANCE_MS)) return occ.originalStart;
    return null;
  };
  const locked = (key: Date) => {
    const current = ex.get(key.getTime());
    const start = current?.overrideStart ?? key;
    return start <= now || ctx.dataKeys.has(key.getTime());
  };

  const consider = (key: Date, view: { cancelled: boolean; start: Date | null; end: Date | null }) => {
    const current = ex.get(key.getTime());
    if (view.cancelled) {
      if (current?.cancelled || locked(key)) return;
      plan.writes.push({ kind: "exception", originalStart: key, overrideStart: null, overrideDurationMin: null, cancelled: true });
      return;
    }
    if (!view.start || !view.end || view.end <= view.start) return;
    const dur = Math.round((view.end.getTime() - view.start.getTime()) / MIN);
    const overrideStart = sameInstant(view.start, key) ? null : view.start;
    const overrideDurationMin = dur === meeting.durationMinutes ? null : dur;
    const wantsNone = overrideStart === null && overrideDurationMin === null;
    if (current?.cancelled) {
      if (!created && !locked(key)) {
        plan.writes.push(
          wantsNone
            ? { kind: "clear_exception", originalStart: key }
            : { kind: "exception", originalStart: key, overrideStart, overrideDurationMin, cancelled: false },
        );
      }
      return;
    }
    if (wantsNone) {
      if (current && !locked(key)) plan.writes.push({ kind: "clear_exception", originalStart: key });
      return;
    }
    const same =
      current &&
      (current.overrideStart?.getTime() ?? null) === (overrideStart?.getTime() ?? null) &&
      (current.overrideDurationMin ?? null) === overrideDurationMin;
    if (same || locked(key)) return;
    plan.writes.push({ kind: "exception", originalStart: key, overrideStart, overrideDurationMin, cancelled: false });
  };

  if (oneOff) {
    const key = meeting.selectedAt;
    if (!gRecurring) {
      if (oneOffMoved) consider(key, { cancelled: false, start: master.start, end: master.end });
      return;
    }
    const inst = copy.instances.find((i) => i.originalStart && sameInstant(i.originalStart, key, ONE_OFF_MATCH_MS));
    if (inst) consider(key, { cancelled: inst.status === "cancelled", start: inst.start, end: inst.end });
    return;
  }

  for (const inst of copy.instances) {
    if (!inst.originalStart) continue;
    const key = findKey(inst.originalStart);
    if (!key) {
      plan.skipped.push("unmatched_instance");
      continue;
    }
    consider(key, { cancelled: inst.status === "cancelled", start: inst.start, end: inst.end });
  }
  for (const exdate of exdatesOf(master.recurrence)) {
    const key = findKey(exdate);
    if (key && key >= new Date(now.getTime() - DAY)) consider(key, { cancelled: true, start: null, end: null });
  }
}

function planGuests(meeting: PlanMeeting, master: GoogleEventView, ctx: PlanContext, plan: ReconcilePlan) {
  const emails = master.attendeeEmails;
  if (!emails || emails.length === 0) return;
  const present = new Set<string>();
  for (const e of emails) {
    const id = ctx.usersByEmail.get(e);
    if (id) present.add(id);
  }
  const have = new Set(meeting.participantUserIds);
  const add = [...present].filter((id) => !have.has(id) && id !== meeting.organizerId);
  const remove = meeting.googleAddedUserIds.filter((id) => have.has(id) && !present.has(id) && id !== meeting.organizerId);
  if (add.length > 0 || remove.length > 0) plan.writes.push({ kind: "guests", add, remove });
}

const sameSet = (a: string[], b: string[]) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((id) => y.has(id));
};

export function planOptional(meeting: PlanMeeting, master: GoogleEventView, ctx: PlanContext, plan: ReconcilePlan) {
  if (!master.optionalAttendeeEmails || !master.attendeeEmails) return;
  const inGoogle = new Set<string>();
  for (const e of master.attendeeEmails) {
    const id = ctx.usersByEmail.get(e);
    if (id) inGoogle.add(id);
  }
  const g = [
    ...new Set(
      master.optionalAttendeeEmails
        .map((e) => ctx.usersByEmail.get(e))
        .filter((id): id is string => !!id && id !== meeting.organizerId),
    ),
  ].sort();
  const d = meeting.optionalUserIds;
  const last = meeting.googleOptionalSynced;
  let next: string[];
  let conflict = false;
  if (last === null || sameSet(g, d)) {
    next = g;
  } else {
    const googleChanged = !sameSet(g, last);
    const daliChanged = !sameSet(d, last);
    next = googleChanged && !daliChanged ? g : d;
    conflict = googleChanged && daliChanged;
  }
  const result = next.filter((id) => inGoogle.has(id) || meeting.participantUserIds.includes(id));
  if (sameSet(result, d) && last !== null && sameSet(g, last)) return;
  plan.writes.push({ kind: "optional", optionalUserIds: result, synced: g, conflict });
}
