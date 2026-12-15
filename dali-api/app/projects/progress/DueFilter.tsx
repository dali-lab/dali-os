import { Select } from "~/components/ui/floating";
import { useDueFilter } from "./hooks";
import { DUE_OPTIONS, type DueFilter as DueValue } from "./state";

export function DueFilter() {
  const { due, active, setDue } = useDueFilter();
  if (!active) return null;
  return (
    <div className="inline-flex items-center gap-2" role="group" aria-label="Due filter">
      <span className="text-xs font-medium text-muted-foreground">Due</span>
      <Select<DueValue>
        ariaLabel="Due"
        value={due}
        options={DUE_OPTIONS}
        buttonClassName="h-8"
        onChange={setDue}
      />
    </div>
  );
}
