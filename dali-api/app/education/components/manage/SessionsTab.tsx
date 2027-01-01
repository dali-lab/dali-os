import { useEffect, useMemo, useState } from "react";
import { Link, useSubmit } from "react-router";
import { CalendarCheck, CalendarDays, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Pill } from "~/components/ui/Pill";
import { Segmented } from "~/components/ui/Segmented";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { useQueuedSearchParams } from "~/hooks/useQueuedSearchParams";
import { cn } from "~/lib/cn";
import { quoted } from "~/lib/confirm-copy";
import { APPLICATION_TZ } from "~/lib/timezone";
import { nextUp, sessionName, sessionWhen } from "~/education/components/course/parts";
import type { ManageOfferingData } from "~/education/lib/manage-offering.server";
import { isMultiSession } from "~/education/lib/offering-type";
import { isSessionUpcoming } from "~/education/lib/session-time";
import { AttendanceView } from "./AttendanceView";
import { RoomBookingsDialog, roomBookingCounts } from "./RoomBookingsDialog";
import { RoomCancellationReminders } from "./RoomCancellationReminders";
import { SessionDialog, type SessionDialogState } from "./SessionDialog";
import { localTimes, nextSessionDefaults } from "./session-times";
import { EmsRoomName, SessionEmsTag } from "./SessionEmsTag";
import { SessionInvites } from "./SessionInvites";
import { SessionMaterials } from "./SessionMaterials";
import { SessionModules } from "./SessionModules";

type Session = ManageOfferingData["offering"]["sessions"][number];

const DELETE_SESSION = "Its assignments are deleted and its calendar invite is cancelled. Materials stay with the course.";

export function SessionsTab({ data }: { data: ManageOfferingData }) {
  const [params, setParams] = useQueuedSearchParams();
  const view = params.get("view") === "attendance" ? "attendance" : "schedule";
  const show = (next: "schedule" | "attendance", session?: string) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next === "attendance") p.set("view", "attendance");
        else p.delete("view");
        if (session) p.set("session", session);
        p.delete("open");
        return p;
      },
      { replace: true, preventScrollReset: true },
    );
  const toggle = (
    <Segmented
      ariaLabel="Sessions view"
      value={view}
      onChange={(v) => show(v)}
      options={[
        { value: "schedule", label: "Schedule" },
        { value: "attendance", label: "Attendance" },
      ]}
    />
  );
  return view === "attendance" ? (
    <AttendanceView data={data} toggle={toggle} onSession={(id) => show("attendance", id)} />
  ) : (
    <Schedule data={data} toggle={toggle} openId={params.get("open")} onAttendance={(id) => show("attendance", id)} />
  );
}

function Schedule({
  data,
  toggle,
  openId,
  onAttendance,
}: {
  data: ManageOfferingData;
  toggle: React.ReactNode;
  openId: string | null;
  onAttendance: (sessionId: string) => void;
}) {
  const { offering, attendanceMatrix, journey, repeatTerms, emsBookings, emsReminders, isCore } = data;
  const { sessions } = offering;
  const submit = useSubmit();
  const { confirm } = useDialog();
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [dialog, setDialog] = useState<SessionDialogState | null>(null);
  const next = nextUp(sessions);

  const roomSessions = useMemo(
    () => sessions.map((s) => ({ id: s.id, label: sessionName(s), datetime: s.datetime, endsAt: s.endsAt, location: s.location })),
    [sessions],
  );
  const pendingRooms = roomBookingCounts(roomSessions, emsBookings).pending;
  const marked = (id: string) => attendanceMatrix.students.some((st) => st.marks[id]);
  const attended = (id: string) => attendanceMatrix.students.filter((st) => st.marks[id] === "Present" || st.marks[id] === "Excused").length;

  const openNew = () =>
    setDialog({
      kind: "new",
      draft: { ...nextSessionDefaults(sessions), title: "", recordingUrl: "", notes: "", journeyModuleIds: [] },
    });
  const openEdit = (s: Session) =>
    setDialog({
      kind: "edit",
      sessionId: s.id,
      label: sessionName(s),
      deletable: !marked(s.id),
      draft: {
        ...localTimes(s),
        title: s.title ?? "",
        location: s.location ?? "",
        recordingUrl: s.recordingUrl ?? "",
        notes: s.notes ?? "",
        journeyModuleIds: s.journeyModuleIds ?? [],
      },
    });
  useEffect(() => {
    const linked = openId && sessions.find((s) => s.id === openId);
    if (linked) openEdit(linked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const remove = async (s: Session) => {
    const ok = await confirm({
      title: `Delete ${quoted(sessionName(s), "this session")}?`,
      description: DELETE_SESSION,
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    setDialog(null);
    void submit({ intent: "delete-session", sessionId: s.id }, { method: "post" });
  };

  const editing = dialog?.kind === "edit" ? sessions.find((s) => s.id === dialog.sessionId) : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {toggle}
        <span className="flex-1" />
        <SessionInvites status={data.calendarInvites} />
        {sessions.length > 0 && (
          <Button variant="secondary" onClick={() => setRoomsOpen(true)}>
            <CalendarCheck className="size-icon" aria-hidden />
            Room bookings
            {pendingRooms > 0 && <Pill dot="waiting">{pendingRooms} pending</Pill>}
          </Button>
        )}
        <Button onClick={openNew}>
          <Plus className="size-icon" aria-hidden />
          Add session
        </Button>
      </div>

      <RoomCancellationReminders reminders={emsReminders} isCore={isCore} tz={APPLICATION_TZ} />

      {sessions.length === 0 ? (
        <EmptyState art="term-calendar" title="No sessions yet">
          {isMultiSession(offering.type)
            ? "Add the first one and set it to repeat for the rest. Sign-up opens once there is at least one."
            : "Add the workshop's session. Sign-up opens once it's here."}
        </EmptyState>
      ) : (
        <ol className={ROWS_CLASS}>
          {sessions.map((s) => {
            const booking = emsBookings[s.id];
            return (
              <li key={s.id} className={cn(ROW_CLASS, "flex items-center gap-4 px-5 py-2.5 text-sm")}>
                <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{s.sequence}</span>
                <div className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-1 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
                  <button
                    type="button"
                    onClick={() => openEdit(s)}
                    className="min-w-0 truncate text-left font-medium text-foreground hover:underline"
                  >
                    {sessionName(s)}
                  </button>
                  <span className="text-muted-foreground">{sessionWhen(s)}</span>
                  <span className="text-muted-foreground max-md:empty:hidden">
                    {marked(s.id) ? (
                      `${attended(s.id)} of ${attendanceMatrix.students.length} attended`
                    ) : s.id === next?.id ? (
                      <span className="font-semibold text-os-accent-ink">Next</span>
                    ) : null}
                  </span>
                  <span className="flex min-w-0 flex-wrap items-center gap-2 text-muted-foreground max-md:empty:hidden md:justify-end">
                    {booking ? (
                      <>
                        <SessionEmsTag booking={booking} canEdit={isCore} />
                        <EmsRoomName room={booking.roomName} />
                      </>
                    ) : s.location?.trim() ? (
                      <span className="truncate">{s.location}</span>
                    ) : isSessionUpcoming(s) ? (
                      <Pill>No room</Pill>
                    ) : null}
                  </span>
                </div>
                <Menu
                  align="right"
                  ariaLabel={`Actions for ${sessionName(s)}`}
                  trigger={<IconButton label={`Actions for ${sessionName(s)}`} icon={MoreHorizontal} size="md" />}
                >
                  <Menu.Item icon={<Pencil className="size-icon-sm" />} onSelect={() => openEdit(s)}>
                    Edit
                  </Menu.Item>
                  <Menu.Item icon={<CalendarDays className="size-icon-sm" />} onSelect={() => onAttendance(s.id)}>
                    Take attendance
                  </Menu.Item>
                  {!marked(s.id) && (
                    <Menu.Item destructive icon={<Trash2 className="size-icon-sm" />} onSelect={() => void remove(s)}>
                      Delete
                    </Menu.Item>
                  )}
                </Menu>
              </li>
            );
          })}
        </ol>
      )}

      {roomsOpen && (
        <RoomBookingsDialog
          sessions={roomSessions}
          bookings={emsBookings}
          isCore={isCore}
          tz={APPLICATION_TZ}
          onClose={() => setRoomsOpen(false)}
        />
      )}

      <SessionDialog
        state={dialog}
        onClose={() => setDialog(null)}
        onDelete={editing && (() => void remove(editing))}
        terms={repeatTerms}
        journeyModules={dialog?.kind === "new" ? (journey?.modules ?? null) : null}
        emsRoom={
          editing && emsBookings[editing.id]
            ? { roomName: emsBookings[editing.id]!.roomName, reservationId: emsBookings[editing.id]!.emsReservationId }
            : null
        }
        connected={
          editing && (
            <SessionLinks
              data={data}
              session={editing}
              attended={marked(editing.id) ? `${attended(editing.id)} of ${attendanceMatrix.students.length} attended` : "No attendance yet"}
              onAttendance={() => {
                setDialog(null);
                onAttendance(editing.id);
              }}
            />
          )
        }
      />
    </div>
  );
}

/** What belongs to a session besides its own details. Each change here saves at once. */
function SessionLinks({
  data,
  session,
  attended,
  onAttendance,
}: {
  data: ManageOfferingData;
  session: Session;
  attended: string;
  onAttendance: () => void;
}) {
  const { offering, materials, offeringFiles, assignments, journey, journeyActivity } = data;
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
  const own = assignments.filter((a) => a.sessionId === session.id);
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-muted-foreground">{attended}</span>
        <button type="button" onClick={onAttendance} className="font-semibold text-os-accent-ink hover:underline">
          Take attendance
        </button>
      </div>
      <SessionMaterials offeringId={offering.id} sessionId={session.id} materials={allMaterials} />
      {journey && (
        <SessionModules
          sessionId={session.id}
          linkedIds={session.journeyModuleIds ?? []}
          modules={journey.modules}
          finishedCount={(id) => journeyActivity?.students.filter((st) => st.modules[id]?.done).length ?? 0}
          studentCount={journeyActivity?.students.length ?? 0}
        />
      )}
      {own.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-muted-foreground">Assignments</span>
          {own.map((a) => (
            <Link key={a.id} to={`/education/manage/assignments/${a.id}`} className="font-semibold text-os-accent-ink hover:underline">
              {a.title}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
