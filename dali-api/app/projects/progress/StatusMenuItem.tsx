import { MenuItem } from "~/components/ui/floating";
import type { TaskStatus } from "~/projects/lib/task-board";
import { StatusDot } from "./PropertyChip";

export const CHECK_SPACER = <span aria-hidden className="block h-4 w-4" />;

export function StatusMenuItem({
  status,
  label,
  checked,
  onSelect,
}: {
  status: TaskStatus;
  label: string;
  checked?: boolean;
  onSelect: () => void;
}) {
  return (
    <MenuItem label={label} checked={checked} icon={checked === undefined ? undefined : CHECK_SPACER} onSelect={onSelect}>
      <StatusDot status={status} />
      {label}
    </MenuItem>
  );
}
