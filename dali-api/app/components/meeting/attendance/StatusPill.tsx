import { Pill, type PillTone } from "~/components/ui/Pill";
import type { AttendanceStatus } from "~/calendar/lib/attendance-summary";

const DOT: Record<AttendanceStatus, PillTone> = { Here: "success", Absent: "danger", Excused: "warning" };

/** A neutral chip with a coloured dot: Here green, Absent red, Excused amber. */
export function StatusPill({ status, className }: { status: AttendanceStatus; className?: string }) {
  return (
    <Pill size="sm" dot={DOT[status]} className={className}>
      {status}
    </Pill>
  );
}

/** The Late flag on a Here row. */
export function LatePill({ className }: { className?: string }) {
  return (
    <Pill size="sm" dot="warning" outline className={className}>
      Late
    </Pill>
  );
}
