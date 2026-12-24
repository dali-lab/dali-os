import type { StatusMeaning } from "~/lib/status-meaning";
import { Pill } from "~/components/ui/Pill";
import type { AttendanceStatus } from "~/calendar/lib/attendance-summary";

const DOT: Record<AttendanceStatus, StatusMeaning> = { Here: "done", Absent: "stopped", Excused: "waiting" };

/** A neutral chip with a coloured dot: Here green, Absent red, Excused amber. */
export function StatusPill({ status, className }: { status: AttendanceStatus; className?: string }) {
  return (
    <Pill dot={DOT[status]} className={className}>
      {status}
    </Pill>
  );
}

/** The Late flag on a Here row. */
export function LatePill({ className }: { className?: string }) {
  return (
    <Pill dot="waiting" className={className}>
      Late
    </Pill>
  );
}
