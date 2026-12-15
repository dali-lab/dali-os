import { SlidersHorizontal } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { ROSTER_COLUMNS, ROSTER_COLUMN_LABELS, type RosterColumn } from "~/alumni/lib/roster-rows";

export function RosterDisplay({
  columns,
  onChange,
}: {
  columns: Record<RosterColumn, boolean>;
  onChange: (next: Record<RosterColumn, boolean>) => void;
}) {
  return (
    <Popover
      ariaLabel="Display"
      trigger={
        <Button variant="ghost" size="sm" className="h-7">
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
          Display
        </Button>
      }
    >
      <fieldset className="flex flex-col gap-2 p-3">
        <legend className="mb-1 text-xs font-medium text-muted-foreground">Columns</legend>
        {ROSTER_COLUMNS.map((c) => (
          <Checkbox
            key={c}
            tone="os"
            label={ROSTER_COLUMN_LABELS[c]}
            checked={columns[c]}
            onChange={(e) => onChange({ ...columns, [c]: e.target.checked })}
          />
        ))}
      </fieldset>
    </Popover>
  );
}
