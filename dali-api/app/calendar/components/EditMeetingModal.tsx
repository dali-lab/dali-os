import { useEffect, useMemo, useRef, useState } from "react";
import { TRACKED_SAVES_TO_GOOGLE } from "~/calendar/lib/stop-tracking";
import { createPortal } from "react-dom";
import { useRevalidator } from "react-router";
import { AlignLeft, Clock, MapPin, UsersRound } from "lucide-react";
import { Modal, ModalHeader, ModalFooter } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { DateField } from "~/components/ui/DateField";
import { TimeField } from "~/components/ui/TimeField";
import {
  OptimalTimePills,
  ParticipantPicker,
  ScheduleWeekGrid,
  type SlotSuggestions,
} from "~/calendar/components/scheduling";
import { RoomLocationField } from "~/rooms/components/RoomLocationField";
import { OptionalGuestsField } from "~/calendar/components/OptionalGuestsField";
import { getZonedYMD, zonedDayStartUtc } from "~/lib/timezone";
import { weekStartIsoForDay, weekWindow } from "~/calendar/lib/view-window";
import { eventTitleOrDefault } from "~/calendar/lib/event-title";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { MeetingNoteFields, useMeetingNote } from "~/calendar/components/MeetingNoteFields";
import type { DefaultNotebookResult } from "~/calendar/components/meeting-note";
import { changedSeriesNotebook, SERIES_CHANGE_CONFIRM, SERIES_UNSET_CONFIRM } from "~/calendar/lib/series-notebook";
import { useSeriesNotebook } from "~/calendar/lib/useSeriesNotebook";
import { newPendingId, usePendingSubmissions } from "~/calendar/lib/pending-submissions";
import type { MentorPairOption, UserOption, WhDay } from "~/calendar/lib/types";
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";
import { confirmGuestChange } from "~/calendar/components/NotesConfirmBody";
import { guestChanges, RESCHEDULE_NOTES_LINE } from "~/calendar/lib/notes-audience";
import { fullName } from "~/lib/display";
import { Button } from "~/components/ui/Button";

// Shape of GET /api/scheduled-meetings/:id/edit-context.
export type EditContext = {
  // The viewer's own schedule inputs for the availability grid.
  viewer: {
    userId: string;
    timezone: string;
    workingHours: WhDay[];
    workingHoursEnabled: boolean;
  };
  // Per-guest RSVP (userId → response), from the meeting's invite notifications.
  responsesByUserId?: Record<string, "Accepted" | "Declined" | "Tentative">;
  notes?: { count: number; path: string } | null;
  meeting: {
    id: string;
    title: string;
    startTime: string | null;
    durationMinutes: number;
    recurrenceRule: string | null;
    location: string | null;
    roomIds: string[];
    description: string | null;
    scopeType: "None" | "Group" | "UserList" | "Project";
    groupId: string | null;
    participantUserIds: string[];
    optionalUserIds?: string[];
    guestEmails: string[];
    googleSynced: boolean;
    organizerId: string;
    upcoming: boolean;
    editLockedReason?: string | null;
    savesToGoogle?: boolean;
  };
  options: {
    users: UserOption[];
    groups: {
      id: string;
      name: string;
      memberIds: string[];
      projectId: string | null;
      systemKey: string | null;
      canFile?: boolean;
    }[];
    mentorPairs?: MentorPairOption[];
  };
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

// An ISO instant → the browser-local "YYYY-MM-DD" / "HH:mm" the date/time fields
// speak (create-side uses the same browser-local convention).
function isoToLocal(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  if (isNaN(d.getTime())) return { date: "", time: "" };
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

const fieldClass =
  "w-full px-3.5 py-2.5 text-sm border border-border rounded-[10px] bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-os-focus";
const labelClass =
  "block text-[11px] font-bold text-muted-foreground uppercase tracking-[0.08em] mb-2";

// A form line with a leading glyph in the gutter, mirroring CreateEventModal's
// guest row so the edit and create surfaces read the same.
function FieldRow({
  icon: Icon,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-4">
      <Icon className="mt-2.5 h-[18px] w-[18px] shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * Edit a meeting's title, time, location, description, and guest list from the
 * Attendance tab. Fetches its context (current values + member/group directory)
 * on open, then posts to
 * /api/scheduled-meetings/:id/update. Recurrence is carried through unchanged —
 * a repeating meeting keeps its cadence; changing the cadence is a follow-up.
 */
export function EditMeetingModal({
  meetingId,
  onClose,
}: {
  meetingId: string;
  onClose: () => void;
}) {
  const revalidator = useRevalidator();
  const pendingStore = usePendingSubmissions();
  const dialog = useDialog();
  const toast = useToast();
  const note = useMeetingNote();
  const { apply: applySeriesNotebook } = useSeriesNotebook();
  const seriesNotebookId = useRef<string | null>(null);
  const [ctx, setCtx] = useState<EditContext | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [location, setLocation] = useState("");
  const [roomIds, setRoomIds] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [guestEmails, setGuestEmails] = useState<string[]>([]);
  const [optionalUserIds, setOptionalUserIds] = useState<string[]>([]);
  const [recurrenceRule, setRecurrenceRule] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The week the availability grid shows. Seeded to the meeting's own week once
  // the context loads; the arrows browse from there.
  const [weekStartIso, setWeekStartIso] = useState<string | null>(null);
  const [optimalSuggestions, setOptimalSuggestions] = useState<SlotSuggestions | null>(null);

  // Load the edit context once when the modal opens.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/scheduled-meetings/${meetingId}/edit-context`, {
          credentials: "include",
        });
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setLoadError(json.error ?? "Couldn't load this meeting.");
          return;
        }
        const data = json as EditContext;
        const { date: d, time: t } = isoToLocal(data.meeting.startTime);
        const end = data.meeting.startTime
          ? isoToLocal(
              new Date(
                new Date(data.meeting.startTime).getTime() +
                  data.meeting.durationMinutes * 60_000,
              ).toISOString(),
            ).time
          : "";
        setTitle(data.meeting.title);
        setDate(d);
        setWeekStartIso(
          d
            ? weekStartIsoForDay(data.viewer.timezone, d)
            : weekWindow(data.viewer.timezone).start.toISOString(),
        );
        setStartTime(t);
        setEndTime(end);
        setRecurrenceRule(data.meeting.recurrenceRule);
        setLocation(data.meeting.location ?? "");
        setRoomIds(data.meeting.roomIds ?? []);
        setDescription(data.meeting.description ?? "");
        setGuestEmails(data.meeting.guestEmails);
        setOptionalUserIds(data.meeting.optionalUserIds ?? []);
        if (data.meeting.scopeType === "Group" && data.meeting.groupId) {
          // Anyone on the meeting who isn't in the group was invited on top of
          // it; select them too so saving doesn't drop them.
          const members = new Set(
            data.options.groups.find((g) => g.id === data.meeting.groupId)?.memberIds ?? [],
          );
          setSelectedGroupIds([data.meeting.groupId]);
          setSelectedUserIds(data.meeting.participantUserIds.filter((id) => !members.has(id)));
        } else {
          setSelectedUserIds(data.meeting.participantUserIds);
          setSelectedGroupIds([]);
        }
        setCtx(data);
      } catch {
        if (!cancelled) setLoadError("Couldn't load this meeting.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [meetingId]);

  const usersById = useMemo(
    () => new Map((ctx?.options.users ?? []).map((u) => [u.id, u])),
    [ctx],
  );
  const groupsById = useMemo(
    () => new Map((ctx?.options.groups ?? []).map((g) => [g.id, g])),
    [ctx],
  );
  const guestResponses = useMemo(
    () => new Map(Object.entries(ctx?.responsesByUserId ?? {})),
    [ctx],
  );

  const resolvedParticipantIds = useMemo(() => {
    const set = new Set<string>(selectedUserIds);
    for (const gid of selectedGroupIds) {
      const g = groupsById.get(gid);
      if (g) for (const uid of g.memberIds) set.add(uid);
    }
    return Array.from(set);
  }, [selectedUserIds, selectedGroupIds, groupsById]);

  const startMin = timeToMinutes(startTime);
  let endMin = timeToMinutes(endTime);
  if (startTime && endTime && endMin <= startMin) endMin += 24 * 60; // next-day rollover
  const durationMinutes = startTime && endTime ? endMin - startMin : 0;
  const timeValid = !startTime || !endTime || durationMinutes > 0;
  // The window room availability is checked against in the Location field.
  const startMs = date && startTime ? new Date(`${date}T${startTime}`).getTime() : NaN;
  const roomWindow =
    !isNaN(startMs) && durationMinutes > 0
      ? {
          startIso: new Date(startMs).toISOString(),
          endIso: new Date(startMs + durationMinutes * 60_000).toISOString(),
        }
      : null;

  // ── Availability grid ──────────────────────────────────────────────────
  // Shown once the meeting has guests (a solo meeting has no availability worth
  // previewing). Same inputs and behavior as the create modal's left panel, so
  // rescheduling doesn't mean deleting and recreating to see the week.
  const timezone = ctx?.viewer.timezone ?? "UTC";
  const hasGuests =
    selectedUserIds.length > 0 || selectedGroupIds.length > 0 || guestEmails.length > 0;
  const gridWeekStartIso = weekStartIso ?? weekWindow(timezone).start.toISOString();
  const gridWeekEndIso = new Date(new Date(gridWeekStartIso).getTime() + 7 * 86_400_000).toISOString();
  const shiftWeek = (weeks: number) => {
    const ymd = getZonedYMD(new Date(gridWeekStartIso), timezone);
    setWeekStartIso(
      zonedDayStartUtc(ymd.year, ymd.month, ymd.day + weeks * 7, timezone).toISOString(),
    );
  };
  const goToThisWeek = () => setWeekStartIso(weekWindow(timezone).start.toISOString());
  // Picking a day moves the preview to that week; the arrows browse freely
  // without rewriting the date (one-directional, as in the create modal).
  const pickDate = (day: string) => {
    setDate(day);
    if (day) setWeekStartIso(weekStartIsoForDay(timezone, day));
  };
  // s / e are "YYYY-MM-DDTHH:mm" local strings from the grid or a pill.
  const handleSelectRange = (s: string, e: string) => {
    const [day, start] = s.split("T");
    pickDate(day ?? "");
    setStartTime(start?.slice(0, 5) ?? "");
    setEndTime(e.split("T")[1]?.slice(0, 5) ?? "");
  };
  const selectedStartLocal = date && startTime ? `${date}T${startTime}` : "";
  const selectedEndLocal =
    !isNaN(startMs) && durationMinutes > 0
      ? (() => {
          const end = new Date(startMs + durationMinutes * 60_000);
          return `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}T${pad(end.getHours())}:${pad(end.getMinutes())}`;
        })()
      : "";
  const gridParticipantIds = ctx
    ? Array.from(new Set([...resolvedParticipantIds, ctx.viewer.userId]))
    : resolvedParticipantIds;

  const noteInvite = useMemo(
    () => ({
      attendeeIds: resolvedParticipantIds,
      groups: ctx?.options.groups ?? [],
      invitedGroups: selectedGroupIds.flatMap((id) => groupsById.get(id) ?? []),
      scopeGroupId: selectedGroupIds.length === 1 && selectedUserIds.length === 0 ? selectedGroupIds[0]! : null,
      viewerId: ctx?.viewer.userId,
      mentorPairs: ctx?.options.mentorPairs ?? [],
    }),
    [resolvedParticipantIds, ctx, selectedGroupIds, selectedUserIds, groupsById],
  );

  useEffect(() => {
    note.setEnabled(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const canSave =
    !!ctx &&
    date !== "" &&
    startTime !== "" &&
    endTime !== "" &&
    durationMinutes > 0 &&
    !saving;

  const rescheduled =
    !!ctx?.meeting.startTime &&
    date !== "" &&
    startTime !== "" &&
    (Date.parse(`${date}T${startTime}`) !== Date.parse(ctx.meeting.startTime) ||
      durationMinutes !== ctx.meeting.durationMinutes);

  async function save() {
    if (!canSave) return;
    if (ctx?.notes) {
      const { added, removed } = guestChanges(ctx.meeting.participantUserIds, resolvedParticipantIds);
      if (added.length > 0 || removed.length > 0) {
        const nameOf = (id: string) => {
          const u = usersById.get(id);
          return (u && (fullName(u) || u.daliEmail)) || "Someone";
        };
        const ok = await confirmGuestChange(dialog, {
          added: added.map(nameOf),
          removed: removed.map(nameOf),
          meetingTitle: eventTitleOrDefault(title),
          everyWeek: !!ctx.meeting.recurrenceRule,
          rescheduled,
        });
        if (!ok) return;
      }
    }
    const newNotebook = changedSeriesNotebook(note.state.place, note.state.auto, seriesNotebookId.current);
    const confirmCopy = newNotebook?.notebookId ? SERIES_CHANGE_CONFIRM : SERIES_UNSET_CONFIRM;
    if (newNotebook && !(await dialog.confirm({ ...confirmCopy }))) return;
    setSaving(true);
    setSaveError(null);
    const originalStart = ctx?.meeting.startTime ? Date.parse(ctx.meeting.startTime) : NaN;
    const newStart = Date.parse(`${date}T${startTime}`);
    // The grid shows the new time and title while the save and the re-read run.
    const clearPending = pendingStore.register({
      id: newPendingId("meeting-update"),
      fields: {
        intent: "meeting-update",
        meetingId,
        title: eventTitleOrDefault(title),
        durationMinutes: String(durationMinutes),
        shiftMs: String(Number.isNaN(originalStart) || Number.isNaN(newStart) ? 0 : newStart - originalStart),
      },
    });
    try {
      // Always sent, blank included: clearing a field has to clear it here and
      // on the linked Google event, which an omitted key would leave untouched.
      const payload: Record<string, unknown> = {
        title: eventTitleOrDefault(title),
        durationMinutes,
        location: location.trim(),
        description: description.trim(),
        guestEmails,
      };
      payload.roomIds = roomIds;
      if (ctx?.meeting.optionalUserIds) {
        const invited = new Set(resolvedParticipantIds);
        payload.optionalUserIds = optionalUserIds.filter((id) => invited.has(id));
      }
      const local = new Date(`${date}T${startTime}`);
      if (!isNaN(local.getTime())) payload.startTime = local.toISOString();
      if (recurrenceRule) payload.recurrenceRule = recurrenceRule;
      if (selectedGroupIds.length === 1) {
        payload.scopeType = "Group";
        payload.groupId = selectedGroupIds[0];
        if (selectedUserIds.length > 0) payload.extraUserIds = selectedUserIds;
      } else if (resolvedParticipantIds.length > 0) {
        payload.scopeType = "UserList";
        payload.participantUserIds = resolvedParticipantIds;
      } else {
        payload.scopeType = "None";
      }

      const res = await fetch(`/api/scheduled-meetings/${meetingId}/update`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        clearPending();
        setSaveError(json.error ?? "Couldn't save changes.");
        setSaving(false);
        return;
      }
      if (newNotebook) await applySeriesNotebook(meetingId, newNotebook.notebookId, "future");
      if (json.gcalError) {
        toast.error(`Saved, but Google Calendar wasn't updated: ${json.gcalError}`);
      }
      void Promise.resolve(revalidator.revalidate()).finally(clearPending);
      onClose();
    } catch {
      clearPending();
      setSaveError("Couldn't save changes.");
      setSaving(false);
    }
  }

  if (typeof document === "undefined") return null;

  // Portaled to <body>: this can open from inside the calendar's event popover,
  // whose positioned ancestors would otherwise trap the fixed overlay.
  return createPortal(
    <Modal
      open
      onClose={onClose}
      labelledBy="edit-meeting-title"
      containerClassName={modalCardClass(ctx && hasGuests ? "max-w-[80rem]" : "max-w-lg")}
      disableEscape={saving}
    >
      <ModalHeader titleId="edit-meeting-title" title="Edit event" onClose={onClose} />

      {loadError ? (
        <p className="text-sm text-destructive">{loadError}</p>
      ) : !ctx ? (
        <div role="status" aria-label="Loading meeting" className="flex animate-pulse flex-col gap-5">
          <div className="h-10 rounded-[10px] bg-muted/40" />
          <div className="h-10 rounded-[10px] bg-muted/40" />
          <div className="h-10 w-2/3 rounded-[10px] bg-muted/40" />
          <div className="h-10 rounded-[10px] bg-muted/40" />
          <div className="h-20 rounded-[10px] bg-muted/40" />
        </div>
      ) : ctx.meeting.editLockedReason ? (
        <p className="text-sm text-muted-foreground">{ctx.meeting.editLockedReason}</p>
      ) : (
        <div className="flex flex-col gap-6 sm:flex-row">
        {hasGuests && (
          <div className="flex min-w-0 shrink-0 flex-col gap-3 sm:w-[56%]">
            <ScheduleWeekGrid
              participantIds={gridParticipantIds}
              users={ctx.options.users}
              workingHours={ctx.viewer.workingHours}
              workingHoursEnabled={ctx.viewer.workingHoursEnabled}
              durationMinutes={durationMinutes}
              timezone={timezone}
              weekStartIso={gridWeekStartIso}
              weekEndIso={gridWeekEndIso}
              onSelectRange={handleSelectRange}
              selectedStartLocal={selectedStartLocal || undefined}
              selectedEndLocal={selectedEndLocal || undefined}
              compact
              enableOptimalTimes
              onSuggestionsChange={setOptimalSuggestions}
              weekNav={{ onShift: shiftWeek, onToday: goToThisWeek }}
            />
            <OptimalTimePills
              suggestions={optimalSuggestions}
              selectedStartLocal={selectedStartLocal || undefined}
              onPick={handleSelectRange}
            />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <TextInput
            id="edit-mtg-title"
            aria-label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add title"
          />

          {/* Guests */}
          <FieldRow icon={UsersRound}>
            <ParticipantPicker
              users={ctx.options.users}
              groups={ctx.options.groups}
              selectedUserIds={selectedUserIds}
              selectedGroupIds={selectedGroupIds}
              onChangeUsers={setSelectedUserIds}
              onChangeGroups={setSelectedGroupIds}
              usersById={usersById}
              groupsById={groupsById}
              resolvedCount={resolvedParticipantIds.length}
              responsesByUserId={guestResponses}
              guestEmails={guestEmails}
              onChangeGuestEmails={ctx.meeting.googleSynced ? setGuestEmails : undefined}
            />
          </FieldRow>
          {ctx.meeting.optionalUserIds && (
            <OptionalGuestsField
              guests={resolvedParticipantIds
                .filter((id) => id !== ctx.meeting.organizerId)
                .map((id) => {
                  const u = usersById.get(id);
                  return { id, name: (u && fullName(u)) || u?.daliEmail || "Unnamed member", photoUrl: u?.photoUrl };
                })}
              optionalIds={optionalUserIds}
              onChange={setOptionalUserIds}
            />
          )}

          {/* Date & Time */}
          <div>
            <label className={labelClass}>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" /> When
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <DateField
                mode="date"
                value={date}
                onChange={pickDate}
                ariaLabel="Date"
                className="min-w-[130px]"
              />
              <TimeField
                value={startTime}
                onChange={(v) => setStartTime(v)}
                ariaLabel="Start time"
                className="w-[110px]"
              />
              <span className="text-xs text-muted-foreground">–</span>
              <TimeField
                value={endTime}
                onChange={(v) => setEndTime(v)}
                ariaLabel="End time"
                className="w-[110px]"
              />
            </div>
            {!timeValid && (
              <p className="mt-1 text-xs text-destructive">End must be after start.</p>
            )}
            {recurrenceRule && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                This event repeats — changes apply to the whole series.
              </p>
            )}
            {rescheduled && ctx.notes && (
              <p className="mt-1.5 text-xs text-muted-foreground">{RESCHEDULE_NOTES_LINE}</p>
            )}
          </div>

          {/* Location */}
          <div>
            <label htmlFor="edit-mtg-location" className={labelClass}>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" /> Location
              </span>
            </label>
            <RoomLocationField
              enabled
              id="edit-mtg-location"
              placeholder="Video call, room, or address"
              value={location}
              onChange={setLocation}
              roomIds={roomIds}
              onRoomsChange={setRoomIds}
              startIso={roomWindow?.startIso}
              endIso={roomWindow?.endIso}
              excludeMeetingId={meetingId}
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="edit-mtg-description" className={labelClass}>
              <span className="inline-flex items-center gap-1">
                <AlignLeft className="h-3 w-3" /> Description
              </span>
            </label>
            <TextArea
              id="edit-mtg-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Add description"
            />
          </div>

          <MeetingNoteFields
            note={note}
            surface="edit"
            fieldClass={fieldClass}
            labelClass={labelClass}
            meetingTitle={title}
            meetingId={meetingId}
            suggest={noteInvite}
            onDefaultLoaded={(def: DefaultNotebookResult) => {
              seriesNotebookId.current = def.kind === "series" ? (def.notebook?.id ?? null) : null;
            }}
          />

          {saveError && <p className="text-sm text-destructive">{saveError}</p>}
        </div>
        </div>
      )}

      {ctx && !loadError && ctx.meeting.savesToGoogle && (
        <p className="text-xs text-muted-foreground">{TRACKED_SAVES_TO_GOOGLE}</p>
      )}

      {ctx && !loadError && !ctx.meeting.editLockedReason && (
        <ModalFooter onCancel={onClose} cancelLabel="Cancel">
          <Button variant="primary" size="md"
            type="button"
            onClick={save}
            disabled={!canSave}
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </ModalFooter>
      )}
    </Modal>,
    document.body,
  );
}
