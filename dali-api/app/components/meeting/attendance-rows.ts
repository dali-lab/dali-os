import { useCallback, useState } from "react";
import type { AttendanceRow } from "~/components/AttendanceChecklist";

export type UseAttendanceRows = {
  rows: AttendanceRow[];
  setRows: React.Dispatch<React.SetStateAction<AttendanceRow[]>>;
  pendingIds: Set<string>;
  toggle: (userId: string, next: boolean) => Promise<void>;
  markScanned: (userId: string) => void;
  here: number;
};

/** One roster for every attendance surface on a page: optimistic toggle with
 *  revert on failure, POSTing to the meeting's attendance endpoint. */
export function useAttendanceRows({
  meetingId,
  occurrenceStart,
  initial,
  endpoint,
}: {
  meetingId: string;
  occurrenceStart: string;
  initial: AttendanceRow[];
  endpoint?: string;
}): UseAttendanceRows {
  const [rows, setRows] = useState(initial);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());

  const toggle = useCallback(
    async (userId: string, next: boolean) => {
      setRows((prev) => prev.map((r) => (r.userId === userId ? { ...r, present: next } : r)));
      setPendingIds((prev) => new Set(prev).add(userId));
      try {
        const res = await fetch(endpoint ?? `/api/scheduled-meetings/${meetingId}/attendance`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, present: next, occurrence: occurrenceStart }),
        });
        if (!res.ok) {
          setRows((prev) => prev.map((r) => (r.userId === userId ? { ...r, present: !next } : r)));
        }
      } catch {
        setRows((prev) => prev.map((r) => (r.userId === userId ? { ...r, present: !next } : r)));
      } finally {
        setPendingIds((prev) => {
          const out = new Set(prev);
          out.delete(userId);
          return out;
        });
      }
    },
    [meetingId, occurrenceStart, endpoint],
  );

  const markScanned = useCallback((userId: string) => {
    setRows((prev) => prev.map((r) => (r.userId === userId ? { ...r, present: true } : r)));
  }, []);

  return { rows, setRows, pendingIds, toggle, markScanned, here: rows.filter((r) => r.present).length };
}
