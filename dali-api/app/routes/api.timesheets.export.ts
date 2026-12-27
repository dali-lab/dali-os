import type { Route } from "./+types/api.timesheets.export";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { resolveUserTimeZone, zonedWallTimeUtc } from "~/lib/timezone";
import { currentTerm, describeRole, getUserRoleInstances, type RoleTerm } from "~/lib/roles";
import { formatPayPeriod, payPeriodFor, PAY_PERIOD_DAYS } from "~/lib/pay-period";
import { recordExtensionConnected } from "~/calendar/lib/jobx-extension.server";
import { timeEntryDayUtc } from "~/calendar/lib/timesheet-day";
import { clockTime, offsetHireHandoffs, splitAtMidnight, type JobxRow } from "~/calendar/lib/jobx-rows";

// Export the caller's Timesheet-tab entries for the JobX browser extension
// (jobx-extension/), one hire and one pay period at a time — JobX timesheets
// are per-job and per-period, so that's the unit the extension fills.
//
// A "hire" is the concrete paid role a TimeEntry is attributed to, keyed by
// roleRefId (see app/lib/roles.ts#getUserRoleInstances), plus a catch-all
// "unassigned" bucket for legacy/unattributed entries. Pay periods are the
// computed fortnights from app/lib/pay-period.ts, not PayPeriod rows — those
// only exist once payroll has closed a period, and the member is filling one
// that's still open.
//
//   ?hire=<roleRefId | "unassigned">  which role; default: one with hours
//   ?period=<YYYY-MM-DD>              any day inside the period; default:
//                                     the role's most recent period with hours
//
// Entry times are wall-clock in the member's timesheet zone, because that's
// what JobX's hour/minute/AM-PM selects take.
const UNASSIGNED_KEY = "unassigned";
const NO_ROLE_LABEL = "No role";
const LOOKBACK_PERIODS = 26;
const DAY_MS = 86_400_000;

const ymd = (d: Date) => d.toISOString().slice(0, 10);

function parsePeriodParam(raw: string | null) {
  const m = raw?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const day = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return isNaN(day.getTime()) ? null : payPeriodFor(day);
}

export async function loader({ request }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  const userId = auth.user.sub;

  const url = new URL(request.url);
  const hireKeyParam = url.searchParams.get("hire");
  const requestedPeriod = parsePeriodParam(url.searchParams.get("period"));

  const now = new Date();
  // Windowed off the UTC day (the member's zone isn't loaded yet); a day of
  // slack absorbs the offset and date-only rows stored at UTC midnight.
  const windowStart = new Date(
    payPeriodFor(new Date(new Date(now).setUTCHours(0, 0, 0, 0))).start.getTime() -
      (LOOKBACK_PERIODS * PAY_PERIOD_DAYS + 1) * DAY_MS,
  );

  const [entries, userRow] = await Promise.all([
    prisma.timeEntry.findMany({
      where: { userId, date: { gte: windowStart } },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
      take: 2000,
      select: {
        date: true,
        hours: true,
        note: true,
        startTime: true,
        endTime: true,
        assignmentType: true,
        roleRefId: true,
      },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { timeZone: true } }),
  ]);

  // Pay periods bucket by day in the user's display zone (User.timeZone).
  const timezone = resolveUserTimeZone(userRow);
  const currentPeriod = payPeriodFor(
    timeEntryDayUtc({ date: now.toISOString(), startTime: now.toISOString() }, timezone),
  );

  type Bucket = { label: string; term: RoleTerm | null; current: boolean; entries: typeof entries };
  const byKey = new Map<string, Bucket>();
  for (const e of entries) {
    const key = e.roleRefId ?? UNASSIGNED_KEY;
    let bucket = byKey.get(key);
    if (!bucket) {
      const role = e.assignmentType && e.roleRefId ? await describeRole(e.assignmentType, e.roleRefId) : null;
      bucket = { label: role?.label ?? NO_ROLE_LABEL, term: role?.term ?? null, current: false, entries: [] };
      byKey.set(key, bucket);
    }
    bucket.entries.push(e);
  }
  const [heldRoles, term] = await Promise.all([
    getUserRoleInstances(userId, undefined, request),
    currentTerm(request),
  ]);
  for (const role of heldRoles) {
    const bucket = byKey.get(role.roleRefId);
    if (bucket) bucket.current = true;
    else {
      byKey.set(role.roleRefId, {
        label: role.label,
        term: role.assignmentType === "Custom" || !term ? null : { code: term.code, sortKey: term.sortKey },
        current: true,
        entries: [],
      });
    }
  }

  const focusPeriod = requestedPeriod ?? currentPeriod;
  const hasHoursIn = (b: Bucket, period: ReturnType<typeof payPeriodFor>) =>
    b.entries.some((e) => {
      const day = timeEntryDayUtc(
        { date: e.date.toISOString(), startTime: e.startTime?.toISOString() ?? null },
        timezone,
      );
      return payPeriodFor(day).index === period.index;
    });
  const hires = Array.from(byKey.entries()).map(([key, b]) => ({
    key,
    b,
    recent: b.current || hasHoursIn(b, focusPeriod),
  }));
  hires.sort(
    (x, y) =>
      Number(x.key === UNASSIGNED_KEY) - Number(y.key === UNASSIGNED_KEY) ||
      Number(y.recent) - Number(x.recent) ||
      (y.b.term?.sortKey ?? -1) - (x.b.term?.sortKey ?? -1),
  );
  const labelOf = (b: Bucket) => (b.term ? `${b.label} · ${b.term.code}` : b.label);

  // Default to a role with hours in the JobX page's period, then any with hours:
  // landing on an empty role would look like the pull had failed.
  const withHours = hires.filter((h) => h.b.entries.length > 0);
  const hireKey =
    hireKeyParam && byKey.has(hireKeyParam)
      ? hireKeyParam
      : (withHours.find((h) => h.key !== UNASSIGNED_KEY && hasHoursIn(h.b, focusPeriod))?.key ??
        withHours[0]?.key ??
        hires[0]?.key ??
        null);
  const availableHires = hires.map((h) => ({
    key: h.key,
    label: labelOf(h.b),
    recent: h.recent || h.key === hireKey,
  }));
  const hire = hireKey ? byKey.get(hireKey)! : null;

  // Every hire's rows are built together: a handoff between two hires is
  // only visible with both on hand, and the shift has to come out the same
  // whichever of the two the extension asks for.
  const rows = offsetHireHandoffs(
    entries.flatMap((e) => {
      // Entries added via the plain date+hours quick-add always get a real
      // startTime/endTime now (see nominalDayRange in calendar.tsx), but
      // older/legacy rows or attendance on a still-unscheduled meeting may
      // not; fall back to a nominal 9am slot so every entry still exports.
      const start =
        e.startTime ??
        zonedWallTimeUtc(
          e.date.getUTCFullYear(),
          e.date.getUTCMonth() + 1,
          e.date.getUTCDate(),
          9,
          0,
          timezone,
        );
      const end = e.endTime ?? new Date(start.getTime() + Math.max(e.hours, 0.25) * 3_600_000);
      return splitAtMidnight(
        { hireKey: e.roleRefId ?? UNASSIGNED_KEY, start, end, hours: e.hours, description: e.note ?? "" },
        timezone,
      );
    }),
  );

  const periods = new Map<
    number,
    { period: ReturnType<typeof payPeriodFor>; entries: JobxRow[]; hours: number }
  >();
  const periodOf = (period: ReturnType<typeof payPeriodFor>) => {
    let p = periods.get(period.index);
    if (!p) {
      p = { period, entries: [], hours: 0 };
      periods.set(period.index, p);
    }
    return p;
  };
  for (const r of rows) {
    if (r.hireKey !== hireKey) continue;
    const [y, m, d] = r.date.split("-").map(Number);
    const p = periodOf(payPeriodFor(new Date(Date.UTC(y!, m! - 1, d!))));
    p.entries.push(r);
    p.hours += r.hours;
  }
  // A period the extension asked for by date stays listed even with no hours,
  // so the picker can show the JobX page's own period as empty rather than
  // silently landing on a different one.
  if (requestedPeriod) periodOf(requestedPeriod);

  const sorted = Array.from(periods.values()).sort((a, b) => b.period.index - a.period.index);
  const selected = requestedPeriod
    ? periods.get(requestedPeriod.index)!
    : sorted.find((p) => p.entries.length > 0);

  const payload = {
    timezone,
    hireKey,
    hireLabel: hire ? labelOf(hire) : null,
    availableHires,
    periodKey: selected ? ymd(selected.period.start) : null,
    periods: sorted.map((p) => ({
      key: ymd(p.period.start),
      start: ymd(p.period.start),
      end: ymd(p.period.end),
      label: formatPayPeriod(p.period, timezone),
      hours: Math.round(p.hours * 100) / 100,
      entryCount: p.entries.length,
      current: p.period.index === currentPeriod.index,
    })),
    entries: (selected?.entries ?? []).map((r) => ({
      date: r.date,
      start: clockTime(r.startMin),
      end: clockTime(r.endMin),
      hours: r.hours,
      description: r.description,
    })),
  };

  await recordExtensionConnected(userId, request);

  return withCors(request, Response.json(payload));
}
