import type { ReactElement } from "react";
import { Ban, Clock, MessageSquare, MoreHorizontal, Pencil, UserCheck } from "lucide-react";
import { Menu, MenuItem, MenuSeparator } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import type { AttendanceStatus } from "~/calendar/lib/attendance-summary";

export type StatusChoice = "here" | "here-late" | "absent" | "excused" | "reason";

/** Here / Here, late / Absent / Excused / Add reason for one person. */
export function StatusMenu({
  name,
  status,
  late,
  reason,
  afterMeeting = false,
  disabled = false,
  onPick,
  trigger,
}: {
  name: string;
  status: AttendanceStatus | null;
  late: boolean;
  reason?: string | null;
  /** After the end there is no "now" to arrive at, so the late row drops its hint. */
  afterMeeting?: boolean;
  disabled?: boolean;
  onPick: (choice: StatusChoice) => void;
  trigger?: ReactElement;
}) {
  return (
    <Menu
      align="right"
      ariaLabel={`Attendance for ${name}`}
      trigger={trigger ?? <IconButton label={`Change attendance for ${name}`} icon={MoreHorizontal} disabled={disabled} />}
    >
      <MenuItem icon={<UserCheck className="size-icon" />} checked={status === "Here" && !late ? true : undefined} onSelect={() => onPick("here")}>
        Here
      </MenuItem>
      <MenuItem
        icon={<Clock className="size-icon" />}
        label="Here, late"
        checked={status === "Here" && late ? true : undefined}
        shortcut={afterMeeting ? undefined : "Arrived now"}
        onSelect={() => onPick("here-late")}
      >
        Here, late
      </MenuItem>
      <MenuItem icon={<Ban className="size-icon" />} checked={status === "Absent" ? true : undefined} onSelect={() => onPick("absent")}>
        Absent
      </MenuItem>
      <MenuItem icon={<Pencil className="size-icon" />} checked={status === "Excused" ? true : undefined} onSelect={() => onPick("excused")}>
        Excused
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<MessageSquare className="size-icon" />} onSelect={() => onPick("reason")}>
        {reason ? "Edit reason" : "Add reason"}
      </MenuItem>
    </Menu>
  );
}
