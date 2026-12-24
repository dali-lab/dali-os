import { X } from "lucide-react";
import { DateField } from "~/components/ui/DateField";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { formatDueOn } from "~/core/lib/milestones";

export const ITEM_CONTROL_CLASS =
  "h-8 rounded-lg border border-os-container bg-os-field px-2.5 text-xs transition-colors hover:border-os-container-hi";

export const formatDeadline = formatDueOn;

export function DeadlineField({ value, onChange }: { value: string | null; onChange: (next: string | null) => void }) {
  return (
    <span className="flex items-center gap-0.5">
      <DateField
        mode="date"
        value={value ?? ""}
        onChange={(next) => onChange(next || null)}
        placeholder="Deadline"
        ariaLabel="Deadline"
        formatValue={formatDeadline}
        className="w-auto"
        buttonClassName={cn(ITEM_CONTROL_CLASS, value ? "text-os-fg" : "text-os-grey")}
      />
      {value && <IconButton label="Clear deadline" icon={X} onClick={() => onChange(null)} />}
    </span>
  );
}
