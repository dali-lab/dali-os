import { useMemo, useState } from "react";
import { useOsChrome } from "~/components/os-chrome";
import { useSearchParams } from "react-router";
import { CalendarCheck, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Pill } from "~/components/ui/Pill";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Segmented } from "~/components/ui/Segmented";
import { isMultiSession } from "~/education/lib/offering-type";
import { toDatetimeLocal } from "~/education/components/OfferingFields";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatSessionWhen } from "~/lib/display";
import type { ManageOfferingLoaderData } from "~/education/routes/education.manage.$offeringId";
import { SessionEmsTag } from "./SessionEmsTag";
import { RoomCancellationReminders } from "./RoomCancellationReminders";
import { RoomBookingsDialog, roomBookingCounts } from "./RoomBookingsDialog";
import { SessionMaterials } from "./SessionMaterials";
import { SessionModules } from "./SessionModules";
import { SessionCalendar, type CalendarSession } from "./SessionCalendar";
import { SessionDialog, type SessionDialogState } from "./SessionDialog";
import {
  addDays,
  formatMonthLabel,
  formatWeekLabel,
  initialFocusDay,
  monthOf,
  nextSessionDefaults,
  shiftMonth,
  splitLocal,
  ymd,
  type CalendarView,
} from "./session-calendar";

type Session = ManageOfferingLoaderData["offering"]["sessions"][number];

const sessionLabel = (s: Session) => (s.title ? `${s.sequence}. ${s.title}` : `Session ${s.sequence}`);

export function SessionsTab({ data }: { data: ManageOfferingLoaderData }) {
  const chrome = useOsChrome();
  const { offering, materials, offeringFiles, assignments, attendanceMatrix, journey, journeyActivity, repeatTerms, emsBookings, emsReminders, isCore } = data;
  const tz = useUserTimeZone();
  const [, setSearchParams] = useSearchParams();
  const today = toDatetimeLocal(new Date()).slice(0, 10);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const roomSessions = offering.sessions.map((s) => ({
    id: s.id,
    label: sessionLabel(s),
    datetime: s.datetime,
    endsAt: s.endsAt,
    location: s.location,
  }));
  const { pending: pendingRooms } = roomBookingCounts(roomSessions, emsBookings);

  const calendarSessions = useMemo<CalendarSession[]>(
    () =>
      offering.sessions.map((s) => {
        const start = splitLocal(toDatetimeLocal(s.datetime));
        const end = s.endsAt ? splitLocal(toDatetimeLocal(s.endsAt)) : null;
        return {
          id: s.id,
          day: start.day,
          start: start.time,
          end: end && end.day === start.day ? end.time : null,
          label: sessionLabel(s),
          location: s.location,
        };
      }),
    [offering.sessions],
  );

  const [view, setView] = useState<CalendarView>("month");
  const [focusDay, setFocusDay] = useState(() => initialFocusDay(calendarSessions, today));
  const [dialog, setDialog] = useState<SessionDialogState | null>(null);

  const step = (dir: 1 | -1) => {
    if (view === "week") return setFocusDay(addDays(focusDay, 7 * dir));
    const next = shiftMonth(monthOf(focusDay), dir);
    setFocusDay(ymd(next.year, next.month, 1));
  };

  const openNew = (day: string | null) => {
    const d = nextSessionDefaults(calendarSessions, day, today);
    setDialog({
      kind: "new",
      draft: {
        date: d.date,
        start: d.start,
        end: d.end,
        title: "",
        location: d.location,
        recordingUrl: "",
        notes: "",
        journeyModuleIds: [],
      },
    });
  };

  const openEdit = (id: string) => {
    const s = offering.sessions.find((x) => x.id === id);
    const local = calendarSessions.find((x) => x.id === id);
    if (!s || !local) return;
    setDialog({
      kind: "edit",
      sessionId: s.id,
      label: sessionLabel(s),
      deletable: !attendanceMatrix.students.some((st) => st.marks[s.id]),
      draft: {
        date: local.day,
        start: local.start,
        end: local.end ?? "",
        title: s.title ?? "",
        location: s.location ?? "",
        recordingUrl: s.recordingUrl ?? "",
        notes: s.notes ?? "",
        journeyModuleIds: s.journeyModuleIds ?? [],
      },
    });
  };

  const connections = makeConnections(data);
  const editingId = dialog?.kind === "edit" ? dialog.sessionId : null;
  const editing = editingId ? offering.sessions.find((s) => s.id === editingId) : undefined;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {view !== "list" && (
          <div className="flex items-center gap-1">
            <IconButton label={view === "week" ? "Previous week" : "Previous month"} icon={ChevronLeft} onClick={() => step(-1)} />
            <IconButton label={view === "week" ? "Next week" : "Next month"} icon={ChevronRight} onClick={() => step(1)} />
            <Button variant="ghost" onClick={() => setFocusDay(today)}>
              Today
            </Button>
          </div>
        )}
        <h2 className={chrome.sectionTitle}>
          {view === "month"
            ? formatMonthLabel(monthOf(focusDay))
            : view === "week"
              ? formatWeekLabel(focusDay)
              : `${offering.sessions.length} ${offering.sessions.length === 1 ? "session" : "sessions"}`}
        </h2>
        <div className="ml-auto flex items-center gap-2">
          <Segmented<CalendarView>
            value={view}
            onChange={setView}
            ariaLabel="Session view"
            options={[
              { value: "month", label: "Month" },
              { value: "week", label: "Week" },
              { value: "list", label: "List" },
            ]}
          />
          {offering.sessions.length > 0 && (
            <Button variant="secondary" onClick={() => setRoomsOpen(true)}>
              <CalendarCheck className="size-icon" aria-hidden />
              Room bookings
              {pendingRooms > 0 && (
                <Pill dot="waiting">
                  {pendingRooms} pending
                </Pill>
              )}
            </Button>
          )}
          <Button onClick={() => openNew(null)}>
            <Plus className="size-icon" aria-hidden />
            Add session
          </Button>
        </div>
      </div>

      <RoomCancellationReminders reminders={emsReminders} isCore={isCore} tz={tz} />

      {offering.sessions.length === 0 && (
        <p className="rounded-os-card bg-card px-6 py-4 text-sm text-muted-foreground border border-border">
          No sessions yet.{" "}
          {isMultiSession(offering.type)
            ? `A ${offering.type.toLowerCase()} needs at least one session before it can publish. Click a day to add one, and set it to repeat to add the rest.`
            : "Click a day to add the workshop's session."}
        </p>
      )}

      {view === "list" ? (
        <ul className="flex flex-col gap-3">
          {offering.sessions.map((s) => (
            <li key={s.id} className="rounded-os-card bg-card p-5 border border-border">
              <div className="mb-3 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold text-foreground">{sessionLabel(s)}</h3>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {formatSessionWhen(s.datetime, s.endsAt, tz)}
                    {s.location && ` · ${s.location}`}
                  </p>
                  {emsBookings[s.id] && (
                    <div className="mt-1.5">
                      <SessionEmsTag booking={emsBookings[s.id]!} canEdit={isCore} />
                    </div>
                  )}
                </div>
                <Button variant="secondary" onClick={() => openEdit(s.id)}>
                  Edit
                </Button>
              </div>
              {connections(s)}
            </li>
          ))}
        </ul>
      ) : (
        <div className="pb-6">
          <SessionCalendar
            view={view}
            focusDay={focusDay}
            today={today}
            sessions={calendarSessions}
            onOpen={openEdit}
            onNew={openNew}
          />
        </div>
      )}

      {roomsOpen && (
        <RoomBookingsDialog
          sessions={roomSessions}
          bookings={emsBookings}
          isCore={isCore}
          tz={tz}
          onClose={() => setRoomsOpen(false)}
        />
      )}

      <SessionDialog
        state={dialog}
        onClose={() => setDialog(null)}
        terms={repeatTerms}
        journeyModules={journey?.modules ?? null}
        connected={
          editing &&
          connections(
            editing,
            () => {
              setDialog(null);
              setSearchParams({ tab: "roster", session: editing.id });
            },
            { modules: false },
          )
        }
      />
    </div>
  );

  function makeConnections(d: ManageOfferingLoaderData) {
    const totalRosterStudents = d.attendanceMatrix.students.length;
    const presentBySession = new Map(
      d.attendanceMatrix.sessions.map((s) => [
        s.id,
        d.attendanceMatrix.students.filter((st) => st.marks[s.id] === "Present").length,
      ]),
    );
    const allMaterials = [
      ...materials.flatMap((top) =>
        [...(top.isFolder ? [] : [top]), ...top.children].map((m) => ({
          id: m.id,
          title: m.title,
          kind: "page" as const,
          sessionId: m.sessionId,
          href: `/documents/${m.id}`,
        })),
      ),
      ...offeringFiles.map((f) => ({ id: f.id, title: f.title, kind: "file" as const, sessionId: f.sessionId, href: f.href })),
    ];
    const finishedCount = (moduleId: string) =>
      journeyActivity?.students.filter((st) => st.modules[moduleId]?.done).length ?? 0;

    return (s: Session, onAttendance?: () => void, show: { modules: boolean } = { modules: true }) => {
      const sessionAssignments = assignments.filter((a) => a.sessionId === s.id);
      return (
        <div className="flex flex-col gap-2 rounded-os-item bg-popover px-4 py-3 text-sm border border-border">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-muted-foreground">
              {totalRosterStudents > 0
                ? `${presentBySession.get(s.id) ?? 0} of ${totalRosterStudents} present`
                : "No enrolled students yet"}
            </span>
            <button
              type="button"
              onClick={onAttendance ?? (() => setSearchParams({ tab: "roster", session: s.id }))}
              className="font-medium text-os-accent-ink hover:underline"
            >
              Take attendance
            </button>
          </div>
          <SessionMaterials offeringId={offering.id} sessionId={s.id} materials={allMaterials} />
          {journey && show.modules && (
            <SessionModules
              sessionId={s.id}
              linkedIds={s.journeyModuleIds ?? []}
              modules={journey.modules}
              finishedCount={finishedCount}
              studentCount={journeyActivity?.students.length ?? 0}
            />
          )}
          {sessionAssignments.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-muted-foreground">Assignments:</span>
              {sessionAssignments.map((a) => (
                <a
                  key={a.id}
                  href={`/education/manage/assignments/${a.id}`}
                  className="text-foreground hover:text-[color:var(--area,var(--color-os-accent))] hover:underline"
                >
                  {a.title}
                </a>
              ))}
            </div>
          )}
        </div>
      );
    };
  }
}
