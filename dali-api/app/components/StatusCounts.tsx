import { StatusMark } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import type { StatusMeaning } from "~/lib/status-meaning";

export type StatusCount<T extends string = string> = { value: T; label: string; dot: StatusMeaning; count: number };

/**
 * "All 18, In review 4": the row under the toolbar of a queue someone works
 * through by status. It takes the place of Status in Filter and of the total.
 */
export function StatusCounts<T extends string>({
  counts,
  value,
  onChange,
  total = counts.reduce((n, c) => n + c.count, 0),
  className,
}: {
  counts: StatusCount<T>[];
  /** null is All. */
  value: T | null;
  onChange: (value: T | null) => void;
  /** When the counts don't add up to everything in the list. */
  total?: number;
  className?: string;
}) {
  const chip = (key: string, on: boolean, pick: T | null, label: string, count: number, dot?: StatusMeaning) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      onClick={() => onChange(on ? null : pick)}
      className={cn(
        "inline-flex h-control items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-sm transition-colors touch:min-h-[40px]",
        on
          ? "border-os-accent-ink bg-os-tab font-semibold text-foreground"
          : cn("border-border bg-card font-medium hover:bg-os-card-hover", count === 0 ? "text-muted-foreground" : "text-foreground"),
      )}
    >
      {dot && <StatusMark meaning={dot} />}
      {label}
      <span className="tabular-nums text-muted-foreground">{count}</span>
    </button>
  );
  return (
    <div role="group" aria-label="Status" className={cn("flex flex-wrap gap-2", className)}>
      {chip("all", value === null, null, "All", total)}
      {counts.map((c) => chip(c.value, value === c.value, c.value, c.label, c.count, c.dot))}
    </div>
  );
}
