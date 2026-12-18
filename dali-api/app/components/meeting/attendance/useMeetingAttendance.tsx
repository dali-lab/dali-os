import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { ABSENCE_NOTE_MAX } from "~/components/AbsenceNoteButton";
import { defaultLate, type AttendanceSource, type AttendanceStatus } from "~/calendar/lib/attendance-summary";
import { conflictMessage, lockedLine, minutesAfter, shortName } from "./attendance-copy";
import { MarkAfterMeetingModal, type AfterMeetingAnswer } from "./MarkAfterMeetingModal";
import type { ChangeSubmit } from "./ChangePopover";
import type { StatusChoice } from "./StatusMenu";
import type { AttendancePanelData, PanelRow } from "./types";

type Wire = "here" | "absent" | "excused";
const WIRE: Record<AttendanceStatus, Wire> = { Here: "here", Absent: "absent", Excused: "excused" };
const toWire = (s: AttendanceStatus | null) => (s === null ? null : WIRE[s]);

type Patch = {
  status?: AttendanceStatus | null;
  late?: boolean;
  arrivedAt?: string | null;
  note?: string | null;
  reason?: string | null;
};

type ServerRow = {
  status: AttendanceStatus | null;
  late: boolean;
  absenceNote: string | null;
  source: AttendanceSource | null;
  markedByUserId: string | null;
  markedAt: string | null;
  checkedInAt: string | null;
  arrivedAt: string | null;
};

export type MeetingAttendance = {
  rows: PanelRow[];
  pendingIds: Set<string>;
  pick: (row: PanelRow, choice: StatusChoice) => Promise<void>;
  change: (row: PanelRow, change: ChangeSubmit) => Promise<boolean>;
  setHere: (userId: string, here: boolean) => void;
  markScanned: (userId: string) => void;
  /** Render once; holds the after-the-meeting question when it's open. */
  modal: ReactNode;
};

export function useMeetingAttendance(data: AttendancePanelData, { now = () => new Date() } = {}): MeetingAttendance {
  const dialog = useDialog();
  const toast = useToast();
  const [rows, setRows] = useState<PanelRow[]>(data.rows);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [asking, setAsking] = useState<{ row: PanelRow; initialLate?: boolean } | null>(null);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  useEffect(() => setRows(data.rows), [data.rows]);

  const viewerName = data.names[data.viewerId] ?? null;
  const endMs = new Date(data.endIso).getTime();
  const afterMeeting = () => now().getTime() > endMs;

  const post = useCallback(
    async (row: PanelRow, patch: Patch, { expect = true }: { expect?: boolean } = {}): Promise<boolean> => {
      const before = rowsRef.current.find((r) => r.userId === row.userId) ?? row;
      const at = now().toISOString();
      const optimistic: PanelRow = {
        ...before,
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.late !== undefined ? { late: patch.late } : {}),
        ...(patch.status !== undefined && patch.status !== "Here" ? { late: false } : {}),
        ...(patch.note !== undefined ? { reason: patch.note } : {}),
      };
      const replace = (next: PanelRow) => setRows((prev) => prev.map((r) => (r.userId === next.userId ? next : r)));
      replace(optimistic);
      setPendingIds((prev) => new Set(prev).add(row.userId));
      try {
        const res = await fetch(`/api/scheduled-meetings/${data.meetingId}/attendance`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: row.userId,
            occurrenceStart: data.occurrenceStart,
            ...(patch.status !== undefined ? { status: toWire(patch.status) } : {}),
            ...(patch.late !== undefined ? { late: patch.late } : {}),
            ...(patch.arrivedAt !== undefined ? { arrivedAt: patch.arrivedAt } : {}),
            ...(patch.note !== undefined ? { note: patch.note } : {}),
            ...(patch.reason ? { reason: patch.reason } : {}),
            ...(expect ? { expectedStatus: toWire(before.status) } : {}),
          }),
        }).catch(() => null);
        const body = (await res?.json().catch(() => null)) as
          | { attendance?: ServerRow; current?: ServerRow; endsAt?: string; error?: string }
          | null;
        if (res?.ok && body?.attendance) {
          const a = body.attendance;
          const statusChanged = a.status !== before.status;
          replace({
            ...before,
            status: a.status,
            late: a.late,
            reason: a.absenceNote,
            source: a.source,
            markedByUserId: a.markedByUserId,
            markedByName: a.markedByUserId ? (data.names[a.markedByUserId] ?? viewerName) : null,
            markedAfterMeeting: statusChanged ? (data.canSeeTimes || row.userId === data.viewerId) && afterMeeting() : before.markedAfterMeeting,
            checkedInAt: a.checkedInAt,
            arrivedAt: a.arrivedAt,
            markedAt: a.markedAt,
            lastChange: {
              fromStatus: before.status,
              toStatus: a.status,
              fromLate: before.late,
              toLate: a.late,
              actorName: viewerName,
              reason: patch.reason ?? null,
              source: "Marker",
              at: data.canSeeTimes || row.userId === data.viewerId ? at : null,
            },
            before: before.lastChange,
          });
          return true;
        }
        replace(before);
        if (res?.status === 409 && body?.current) {
          const c = body.current;
          replace({ ...before, status: c.status, late: c.late, reason: c.absenceNote, source: c.source, markedByUserId: c.markedByUserId });
          toast.error(
            conflictMessage(row.name, c.status, c.late, c.markedByUserId ? (data.names[c.markedByUserId] ?? null) : null),
          );
        } else if (res?.status === 403 && body?.endsAt) {
          toast.error(lockedLine(body.endsAt));
        } else {
          toast.error(`Couldn’t save attendance for ${row.name}.`);
        }
        return false;
      } finally {
        setPendingIds((prev) => {
          const out = new Set(prev);
          out.delete(row.userId);
          return out;
        });
      }
    },
    [data.meetingId, data.occurrenceStart, data.names, data.canSeeTimes, data.viewerId, viewerName, toast],
  );

  const markHere = useCallback(
    async (row: PanelRow) => {
      const at = now();
      if (row.status === "Here") {
        if (row.late) await post(row, { late: false });
        return;
      }
      const late =
        defaultLate({
          source: "Marker",
          at,
          occurrenceStart: new Date(data.startIso),
          occurrenceEnd: new Date(data.endIso),
        }) ?? false;
      const ok = await post(row, { status: "Here", late });
      if (ok && late) {
        const min = minutesAfter(at.toISOString(), data.startIso);
        toast.info(`${shortName(row.name)} marked here, late. It’s ${min} min after the start.`, {
          actions: [
            {
              label: "They were on time",
              onClick: () => {
                const current = rowsRef.current.find((r) => r.userId === row.userId);
                if (current) void post(current, { late: false });
              },
            },
          ],
        });
      }
    },
    [post, data.startIso, data.endIso, toast],
  );

  const pick = useCallback(
    async (row: PanelRow, choice: StatusChoice) => {
      switch (choice) {
        case "here":
          if (afterMeeting() && row.status !== "Here") return setAsking({ row });
          return void (await markHere(row));
        case "here-late":
          if (afterMeeting()) return setAsking({ row, initialLate: true });
          return void (await post(row, { status: "Here", late: true }));
        case "absent": {
          if (row.status === "Here" && (row.source === "SelfCheckIn" || row.source === "Scan")) {
            const first = row.name.split(" ")[0] ?? row.name;
            const ok = await dialog.confirm({
              title: `Mark ${first} absent?`,
              description: `${first} already checked in. Their check-in stays in the history either way.`,
              confirmLabel: "Mark absent",
              tone: "destructive",
            });
            if (!ok) return;
          }
          return void (await post(row, { status: "Absent" }));
        }
        case "excused":
          return void (await post(row, { status: "Excused" }));
        case "reason": {
          const next = await dialog.prompt({
            title: row.reason ? "Edit reason" : "Add reason",
            description: `Everyone invited sees the reason for ${row.name}.`,
            label: "Reason",
            defaultValue: row.reason ?? "",
            confirmLabel: "Save",
            multiline: true,
            validate: (v) => (v.trim().length > ABSENCE_NOTE_MAX ? `Keep it under ${ABSENCE_NOTE_MAX} characters.` : null),
          });
          if (next === null) return;
          return void (await post(row, { note: next.trim() || null }, { expect: false }));
        }
      }
    },
    [post, markHere, dialog],
  );

  const change = useCallback(
    (row: PanelRow, c: ChangeSubmit) =>
      post(row, {
        status: c.status,
        late: c.late,
        ...(c.late ? { arrivedAt: c.arrivedAt } : {}),
        reason: c.reason,
        ...(c.status === "Excused" ? { note: c.reason } : {}),
      }),
    [post],
  );

  const setHere = useCallback(
    (userId: string, here: boolean) => {
      const row = rowsRef.current.find((r) => r.userId === userId);
      if (!row) return;
      if (here) void pick(row, "here");
      else void post(row, { status: null });
    },
    [pick, post],
  );

  const markScanned = useCallback((userId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.userId === userId && r.status !== "Here" ? { ...r, status: "Here", source: "Scan" } : r)),
    );
  }, []);

  const modal = asking ? (
    <MarkAfterMeetingModal
      name={asking.row.name}
      meetingTitle={data.meetingTitle}
      startIso={data.startIso}
      endIso={data.endIso}
      initialLate={asking.initialLate}
      onClose={() => setAsking(null)}
      onSubmit={(a: AfterMeetingAnswer) =>
        void post(asking.row, { status: "Here", late: a.late, ...(a.late ? { arrivedAt: a.arrivedAt } : {}) })
      }
    />
  ) : null;

  return { rows, pendingIds, pick, change, setHere, markScanned, modal };
}
