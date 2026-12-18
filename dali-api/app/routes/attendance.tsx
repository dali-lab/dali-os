import { useEffect, useMemo, useState } from "react";
import { Link, redirect, useFetcher, useLoaderData, useSearchParams } from "react-router";
import {
  ClipboardCheck,
  ChevronDown,
  ChevronRight,
  CalendarClock,
  Lock,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import type { Route } from "./+types/attendance";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { isCore, isProjectMember } from "~/lib/roles";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { loadAttendanceFeed, type AttendanceCard } from "~/lib/attendance-feed.server";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { attendanceResultResponse } from "~/calendar/lib/attendance-response.server";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { parseOccurrenceParam } from "~/calendar/lib/meeting-occurrences";
import { formatDateShort, formatTimeOnly } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { NoAttendanceEventsState, NoAttendanceMatchState } from "~/components/attendance/AttendanceEmptyStates";
import { SearchInput } from "~/components/ui/SearchInput";
import { LoadMore } from "~/components/ui/Pager";
import { fetchCursorPage, useLoadMore } from "~/hooks/useLoadMore";
import { Menu, Select } from "~/components/ui/floating";
import { EditMeetingModal } from "~/calendar/components/EditMeetingModal";
import { useCancelAttendanceEvent } from "~/calendar/lib/attendance-cancel";
import { STOP_TRACKING_LABEL } from "~/calendar/lib/stop-tracking";
import { ABSENCE_NOTE_MAX } from "~/components/AbsenceNoteButton";
import { sortAttendees, type AttendeeSort } from "~/lib/attendee-sort";
import { attendanceSections } from "~/calendar/lib/attendance-summary";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { useToast } from "~/components/ui/toast";
import { AttendanceHoverCard } from "~/components/meeting/attendance/AttendanceHoverCard";
import { ChangePopover, type ChangeSubmit } from "~/components/meeting/attendance/ChangePopover";
import { LatePill, StatusPill } from "~/components/meeting/attendance/StatusPill";
import {
  TIMES_RULE,
  conflictMessage,
  lockedLine,
  summaryLine,
} from "~/components/meeting/attendance/attendance-copy";

export const UPCOMING_FOOTER = "Statuses show here once the meeting starts.";

const NAME_SORTS: { value: AttendeeSort; label: string }[] = [
  { value: "name-asc", label: "Names A to Z" },
  { value: "name-desc", label: "Names Z to A" },
];
const MARKED_SORT: { value: AttendeeSort; label: string } = { value: "marked-desc", label: "Recently marked first" };

export const meta: Route.MetaFunction = () => [{ title: "Attendance · DALI OS" }];

export const handle = {
  breadcrumb: () => "Attendance",
};

// Lab-wide Attendance: access is by invitation, enforced by the feed query.
export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");

  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
  const core = await isCore(auth.user.sub, request);
  const { items, nextCursor } = await loadAttendanceFeed({ userId: auth.user.sub, core }, { q });
  return { events: items, nextCursor, q };
}

// Save (or clear) the absence note on one roster row. Writing is gated by the
// same organizer / Core / project-member rule that governs marking attendance —
// this page is otherwise read-only and open to everyone invited, so the gate is
// re-checked here rather than trusted from the loader's `canManage`.
export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const form = await request.formData();
  if (form.get("intent") !== "set-absence-note") {
    return Response.json({ error: "Unknown intent" }, { status: 400 });
  }
  const meetingId = String(form.get("meetingId") ?? "");
  const occurrenceStart = parseOccurrenceParam(form.get("occurrenceStart"));
  const userId = String(form.get("userId") ?? "");
  if (!meetingId || !userId) {
    return Response.json({ error: "Missing meetingId or userId" }, { status: 400 });
  }
  const raw = String(form.get("note") ?? "").trim();
  if (raw.length > ABSENCE_NOTE_MAX) {
    return Response.json({ error: "Note is too long" }, { status: 400 });
  }
  // An emptied note clears the column rather than storing "".
  const absenceNote = raw || null;

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: { id: true, organizerId: true, projectId: true },
  });
  if (!meeting) return Response.json({ error: "Not found" }, { status: 404 });

  const [core, member] = await Promise.all([
    isCore(auth.user.sub),
    meeting.projectId
      ? isProjectMember(auth.user.sub, meeting.projectId)
      : Promise.resolve(false),
  ]);
  if (auth.user.sub !== meeting.organizerId && !core && !member) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const onRoster = await prisma.meetingAttendance.findFirst({
    where: { scheduledMeetingId: meeting.id, userId, ...(occurrenceStart ? { occurrenceStart } : {}) },
    orderBy: { occurrenceStart: "asc" },
    select: { occurrenceStart: true },
  });
  if (!onRoster) return Response.json({ error: "Not on this roster" }, { status: 404 });

  const result = await setAttendanceStatus({
    meetingId: meeting.id,
    occurrenceStart: onRoster.occurrenceStart,
    userId,
    note: absenceNote,
    actorId: auth.user.sub,
    actorIsCoreOrAdmin: core,
    source: "Marker",
  });
  if (result.kind !== "ok") {
    return attendanceResultResponse(result, { viewerId: auth.user.sub, canSeeTimes: false });
  }
  return Response.json({ ok: true });
}

type AttendanceEvent = AttendanceCard;
type Attendee = AttendanceCard["attendees"][number];

export const RULE_LINE =
  "Late means more than 10 min after the start. Optional guests only count if they come. Everyone invited sees each person’s status and reason.";
const SECTION_LIMIT = 6;

function startMs(e: AttendanceEvent, fallback: number): number {
  return e.startsAt ? Date.parse(e.startsAt) : fallback;
}

const fetchOlder = (q: string) => (cursor: string) => {
  const params = new URLSearchParams({ cursor });
  if (q) params.set("q", q);
  return fetchCursorPage<AttendanceEvent>(`/api/attendance/feed?${params}`);
};

export default function AttendancePage() {
  const data = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(data.q);
  const [sort, setSort] = useState<AttendeeSort>("name-asc");

  useEffect(() => {
    const next = query.trim();
    if (next === data.q) return;
    const id = window.setTimeout(
      () =>
        setSearchParams(next ? { q: next } : {}, { replace: true, preventScrollReset: true }),
      300,
    );
    return () => window.clearTimeout(id);
  }, [query, data.q, setSearchParams]);

  const { items: events, pager } = useLoadMore<AttendanceEvent>({
    items: data.events,
    nextCursor: data.nextCursor,
    fetchPage: fetchOlder(data.q),
    idOf: (e) => e.id,
    resetKey: data.q,
  });

  const { now, upcoming, past } = useMemo(() => {
    const ascending = (a: AttendanceEvent, b: AttendanceEvent) =>
      startMs(a, Number.POSITIVE_INFINITY) - startMs(b, Number.POSITIVE_INFINITY);
    const nowList = events.filter((e) => e.started && !e.isPast).sort(ascending);
    const up = events.filter((e) => !e.started && !e.isPast).sort(ascending);
    const pa = events
      .filter((e) => e.isPast)
      .sort((a, b) => startMs(b, Number.NEGATIVE_INFINITY) - startMs(a, Number.NEGATIVE_INFINITY));
    return { now: nowList, upcoming: up, past: pa };
  }, [events]);
  // Marked times are only sent to people who may see them, so the order is only real for them.
  const sorts = events.some((e) => e.canSeeTimes) ? [...NAME_SORTS, MARKED_SORT] : NAME_SORTS;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">Attendance</h1>

      {events.length === 0 && !data.q && !query ? (
        <NoAttendanceEventsState />
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <SearchInput
                size="sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by event, organizer, project, or attendee…"
                aria-label="Search attendance events"
                containerClassName="min-w-48 flex-1"
              />
              <Select
                value={sort}
                options={sorts}
                onChange={setSort}
                ariaLabel="Sort attendees"
                align="right"
              />
            </div>
            <p className="text-xs text-muted-foreground">{RULE_LINE}</p>
          </div>
          {events.length === 0 ? (
            <NoAttendanceMatchState />
          ) : (
            <>
              <EventSection title="Happening now" events={now} sort={sort} />
              <EventSection title="Upcoming" events={upcoming} sort={sort} />
              <EventSection title="Past" events={past} sort={sort} />
              <LoadMore {...pager} />
            </>
          )}
        </>
      )}
    </div>
  );
}

function EventSection({
  title,
  events,
  sort,
}: {
  title: string;
  events: AttendanceEvent[];
  sort: AttendeeSort;
}) {
  if (events.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
        <CalendarClock className="w-3.5 h-3.5" aria-hidden /> {title}
        <span className="tabular-nums text-muted-foreground/70">· {events.length}</span>
      </h2>
      <ul className="flex flex-col gap-3">
        {events.map((event) => (
          <EventCard key={event.id} event={event} sort={sort} />
        ))}
      </ul>
    </section>
  );
}

async function fetchCard(meetingId: string, occurrenceStart: string): Promise<AttendanceEvent | null> {
  const params = new URLSearchParams({ meetingId, occurrenceStart });
  const res = await fetch(`/api/attendance/feed?${params}`, { credentials: "include" });
  if (!res.ok) return null;
  const body = (await res.json()) as { card?: AttendanceEvent | null };
  return body.card ?? null;
}

function useSaveChange(event: AttendanceEvent, onCard: (card: AttendanceEvent) => void) {
  const toast = useToast();
  const names = useMemo(() => {
    const out = new Map<string, string>();
    for (const a of event.attendees) {
      out.set(a.userId, a.name);
      if (a.markedByUserId && a.markedByName) out.set(a.markedByUserId, a.markedByName);
    }
    return out;
  }, [event.attendees]);

  return async (row: Attendee, change: ChangeSubmit): Promise<boolean> => {
    const refresh = () =>
      fetchCard(event.meetingId, event.occurrenceStart).then((card) => card && onCard(card));
    let res: Response;
    try {
      res = await fetch(`/api/scheduled-meetings/${event.meetingId}/attendance`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: row.userId,
          occurrenceStart: event.occurrenceStart,
          status: change.status === "Excused" ? "excused" : "here",
          late: change.late,
          arrivedAt: change.arrivedAt,
          note: change.status === "Excused" ? change.reason : "",
          reason: change.reason,
          expectedStatus: row.status ? row.status.toLowerCase() : null,
        }),
      });
    } catch {
      toast.error("Couldn’t save the change. Try again.");
      return false;
    }
    if (res.ok) {
      await refresh();
      return true;
    }
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      endsAt?: string;
      current?: { status: Attendee["status"]; late: boolean; markedByUserId: string | null };
    };
    if (res.status === 409 && body.current) {
      const by = body.current.markedByUserId ? (names.get(body.current.markedByUserId) ?? null) : null;
      toast.error(conflictMessage(row.name, body.current.status, body.current.late, by));
      await refresh();
      return true;
    }
    if (res.status === 403 && body.endsAt) {
      toast.error(lockedLine(body.endsAt));
      await refresh();
      return false;
    }
    toast.error(body.error ?? "Couldn’t save the change. Try again.");
    return false;
  };
}

function EventCard({ event: loaded, sort }: { event: AttendanceEvent; sort: AttendeeSort }) {
  const tz = useUserTimeZone();
  const cancelFetcher = useFetcher();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [refreshed, setRefreshed] = useState<AttendanceEvent | null>(null);
  useEffect(() => setRefreshed(null), [loaded]);
  const event = refreshed ?? loaded;
  const saveChange = useSaveChange(event, setRefreshed);
  const cancelEvent = useCancelAttendanceEvent(event, cancelFetcher);

  const { summary } = event;
  const pct = summary.denominator > 0 ? Math.round((summary.here / summary.denominator) * 100) : 0;
  const pendingIds = new Set(event.pendingRequests.map((q) => q.userId));
  const extras = summaryLine([
    [summary.absent, "absent"],
    [summary.excused, "excused"],
    [event.pendingRequests.length, "can’t make it"],
    [event.optionalCount, "optional"],
  ]);
  const viewer = event.attendees.find((a) => a.userId === event.viewerId) ?? null;
  const sections = attendanceSections({
    rows: event.attendees,
    optionalUserIds: event.attendees.filter((a) => a.optional).map((a) => a.userId),
  });
  const closedAbsent = event.selfCheckIn ? sections.absent.filter((r) => r.source === "System") : [];
  const otherAbsent = sections.absent.filter((r) => !closedAbsent.includes(r));
  const notMarked = sections.notMarked.filter((r) => !pendingIds.has(r.userId));
  const invited = [...sections.here, ...sections.absent, ...notMarked, ...sections.optional].filter(
    (r) => !pendingIds.has(r.userId),
  );
  const sorted = (rows: Attendee[]) => sortAttendees(rows, sort);
  const subtitle = [
    event.startsAt ? formatDateShort(new Date(event.startsAt), tz) : "No start time",
    `Organizer ${event.organizerName}`,
    event.scope !== "General" ? event.scope : null,
    event.selfCheckIn ? "Self check-in" : null,
  ].filter(Boolean);

  return (
    <li className="rounded-os-card bg-os-container/40 overflow-hidden">
      <div className="flex items-stretch hover:bg-muted/30 transition-colors">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="min-w-0 flex-1 text-left px-4 py-3.5 flex items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-os-accent/40"
        >
          <span className="mt-1 text-muted-foreground flex-shrink-0" aria-hidden>
            {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="font-heading font-semibold text-foreground truncate">{event.title}</h3>
            <p className="text-xs text-muted-foreground mt-1">{subtitle.join(" · ")}</p>
            {event.started || event.isPast ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                <ProgressBar pct={pct} className="w-full max-w-xs flex-1" />
                <span className="text-xs tabular-nums text-muted-foreground" data-testid="attendance-card-summary">
                  <span className="text-foreground">
                    {summary.here} of {summary.denominator} here
                  </span>
                  {extras && ` · ${extras}`}
                </span>
              </div>
            ) : (
              <p className="mt-1 text-xs tabular-nums text-muted-foreground" data-testid="attendance-card-summary">
                {[`${event.invited} invited`, extras].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
        </button>
        <div className="flex items-start gap-2 pr-3 pt-3.5 flex-shrink-0">
          <EventHeadStatus event={event} viewer={viewer} tz={tz} />
          {event.canManage ? (
            event.started && (event.canChange || !event.isPast) && (
              <Link
                to={meetingOccurrenceHref(event.meetingId, event.occurrenceStart)}
                className={buttonClasses("secondary", "xs")}
              >
                Mark attendance
              </Link>
            )
          ) : (
            <Link
              to={meetingOccurrenceHref(event.meetingId, event.occurrenceStart)}
              className="p-1.5 rounded-md text-muted-foreground hover:text-[var(--area)] hover:bg-[color-mix(in_srgb,var(--area)_12%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
              aria-label="Open meeting"
              title="Open meeting"
            >
              <ClipboardCheck className="w-4 h-4" />
            </Link>
          )}
          {event.canEdit && (
            <Menu
              align="right"
              trigger={
                <button
                  type="button"
                  aria-label="Event options"
                  disabled={cancelFetcher.state !== "idle"}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40 disabled:opacity-50"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              }
            >
              <Menu.Item icon={<Pencil className="h-3.5 w-3.5" />} onSelect={() => setEditing(true)}>
                Edit event
              </Menu.Item>
              <Menu.Separator />
              {(!event.tracked || event.savesToGoogle) && (
                <Menu.Item
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onSelect={() => void cancelEvent()}
                  destructive
                >
                  Cancel event
                </Menu.Item>
              )}
              {event.tracked && (
                <Menu.Item
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onSelect={() => void cancelEvent({ stopTracking: true })}
                  destructive
                >
                  {STOP_TRACKING_LABEL}
                </Menu.Item>
              )}
            </Menu>
          )}
        </div>
      </div>

      {editing && <EditMeetingModal meetingId={event.meetingId} onClose={() => setEditing(false)} />}

      {open && (
        <div className="border-t border-border bg-muted/15">
          {event.attendees.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground italic">No invitees on this event.</p>
          ) : (
            <>
              {event.changesClosed && event.canManage && event.changesClosedAt && (
                <p className="flex items-center gap-1.5 px-4 pt-3 text-xs text-muted-foreground">
                  <Lock className="h-3.5 w-3.5" aria-hidden />
                  {lockedLine(event.changesClosedAt)}
                </p>
              )}
              <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4 px-4 py-4">
                {event.started || event.isPast ? (
                  <>
                    <div className="min-w-0">
                      <RosterSection title="Here" rows={sorted(sections.here)} event={event} onSave={saveChange} />
                    </div>
                    <div className="min-w-0 flex flex-col gap-4">
                      <PendingSection event={event} />
                      <RosterSection
                        title="Marked absent at close"
                        rows={sorted(closedAbsent)}
                        event={event}
                        onSave={saveChange}
                      />
                      <RosterSection title="Absent" rows={sorted(otherAbsent)} event={event} onSave={saveChange} />
                      <RosterSection title="Excused" rows={sorted(sections.excused)} event={event} onSave={saveChange} />
                      <RosterSection title="Not marked" rows={sorted(notMarked)} event={event} onSave={saveChange} />
                      <RosterSection
                        title="Optional, not counted"
                        rows={sorted(sections.optional)}
                        event={event}
                        onSave={saveChange}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="min-w-0">
                      <RosterSection title="Invited" rows={sorted(invited)} event={event} onSave={saveChange} />
                    </div>
                    <div className="min-w-0 flex flex-col gap-4">
                      <PendingSection event={event} />
                      <RosterSection title="Excused" rows={sorted(sections.excused)} event={event} onSave={saveChange} />
                    </div>
                  </>
                )}
              </div>
              <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">
                {!event.started && !event.isPast
                  ? UPCOMING_FOOTER
                  : `${event.canSeeTimes ? "Hover a name to see when they arrived." : "Only you see your own check-in time."} ${TIMES_RULE}`}
              </p>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function EventHeadStatus({ event, viewer, tz }: { event: AttendanceEvent; viewer: Attendee | null; tz: string }) {
  if (event.attendanceNotTaken) {
    return (
      <Pill size="sm" dot="neutral">
        Attendance not taken
      </Pill>
    );
  }
  if (event.checkInOpensAt) {
    return (
      <span className="pt-1 text-xs text-muted-foreground">
        Check-in opens {formatTimeOnly(event.checkInOpensAt, tz)}
      </span>
    );
  }
  if (!viewer?.status || event.canManage) return null;
  const checkedIn =
    viewer.status === "Here" && viewer.checkedInAt && (viewer.source === "SelfCheckIn" || viewer.source === "Scan")
      ? viewer.checkedInAt
      : null;
  return (
    <span className="flex items-center gap-2">
      <StatusPill status={viewer.status} />
      {viewer.late && <LatePill />}
      {checkedIn && (
        <span className="text-xs text-muted-foreground">You checked in {formatTimeOnly(checkedIn, tz)}</span>
      )}
    </span>
  );
}

function PendingSection({ event }: { event: AttendanceEvent }) {
  if (event.pendingRequests.length === 0) return null;
  return (
    <section className="flex flex-col gap-1" aria-label="Can’t make it">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Can’t make it · {event.pendingRequests.length}
      </h4>
      <ul className="flex flex-col">
        {event.pendingRequests.map((q) => (
          <li key={q.id} className="flex items-center gap-2.5 py-1.5 text-sm">
            <Avatar name={q.name} size="compact" className="flex-shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-foreground">{q.name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground break-words">“{q.reason}” · Waiting for a decision</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RosterSection({
  title,
  rows,
  event,
  onSave,
}: {
  title: string;
  rows: Attendee[];
  event: AttendanceEvent;
  onSave: (row: Attendee, change: ChangeSubmit) => Promise<boolean>;
}) {
  const [showAll, setShowAll] = useState(false);
  if (rows.length === 0 && title !== "Here" && title !== "Invited") return null;
  const visible = showAll || rows.length <= SECTION_LIMIT + 1 ? rows : rows.slice(0, SECTION_LIMIT);
  return (
    <section className="flex flex-col gap-1" aria-label={title}>
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title} · {rows.length}
      </h4>
      {rows.length === 0 ? (
        <p className="py-1 text-sm text-muted-foreground">Nobody yet.</p>
      ) : (
        <ul className="flex flex-col">
          {visible.map((row) => (
            <RosterRow key={row.userId} row={row} event={event} onSave={onSave} />
          ))}
        </ul>
      )}
      {visible.length < rows.length && (
        <Button variant="ghost" size="xs" className="self-start" onClick={() => setShowAll(true)}>
          Show all {rows.length}
        </Button>
      )}
    </section>
  );
}

function RosterRow({
  row,
  event,
  onSave,
}: {
  row: Attendee;
  event: AttendanceEvent;
  onSave: (row: Attendee, change: ChangeSubmit) => Promise<boolean>;
}) {
  const startIso = event.startsAt ?? event.occurrenceStart;
  return (
    <li className="flex items-center gap-2.5 py-1.5 text-sm" data-testid="attendance-roster-row">
      <Avatar name={row.name} size="compact" className="flex-shrink-0" />
      <div className="min-w-0 flex-1">
        <AttendanceHoverCard row={row} startIso={startIso}>
          <span
            tabIndex={0}
            className="inline-block max-w-full truncate align-top text-foreground rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
          >
            {row.name}
          </span>
        </AttendanceHoverCard>
        {row.reason && row.status !== "Here" && (
          <p className="mt-0.5 text-xs text-muted-foreground break-words">{row.reason}</p>
        )}
      </div>
      <div className="flex flex-shrink-0 items-center gap-2">
        {row.late && <LatePill />}
        {row.optional && row.status === "Here" && <span className="text-xs text-muted-foreground">Optional</span>}
        {row.status === null && !row.optional && event.started && (
          <span className="text-xs text-muted-foreground">Counts as not here</span>
        )}
        {event.canChange && event.endsAt && (
          <ChangePopover
            name={row.name}
            startIso={startIso}
            endIso={event.endsAt}
            deadlineIso={event.changesClosed ? null : event.changesClosedAt}
            initial={row.status === "Excused" ? "excused" : row.late ? "here-late" : "here"}
            onSave={(change) => onSave(row, change)}
            trigger={
              <Button variant="ghost" size="xs" aria-label={`Change ${row.name}`}>
                Change
              </Button>
            }
          />
        )}
      </div>
    </li>
  );
}
