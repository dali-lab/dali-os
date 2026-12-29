import { StatusMark } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { STATUS_DOT, type StatusMeaning } from "~/lib/status-meaning";

export type StatusCount<T extends string = string> = { value: T; label: string; dot?: StatusMeaning; count: number };

/** A bar split by its counts, in the colors of their dots. Say the counts in words beside it. */
export function StatusBar({ counts, className }: { counts: StatusCount[]; className?: string }) {
  const shown = counts.filter((c) => c.count > 0);
  if (shown.length === 0) return null;
  return (
    <div aria-hidden data-slot="bar" className={cn("flex h-2 gap-0.5 overflow-hidden rounded-full", className)}>
      {shown.map((c) => (
        <span key={c.value} data-value={c.value} className={cn("min-w-1", STATUS_DOT[c.dot ?? "unset"])} style={{ flexGrow: c.count }} />
      ))}
    </div>
  );
}

/**
 * "All 18, In review 4": the row under the toolbar of a queue someone works
 * through by status. It takes the place of Status in Filter and of the total.
 */
export function StatusCounts<T extends string>({
  counts,
  value,
  onChange,
  total = counts.reduce((n, c) => n + c.count, 0),
  label = "Status",
  bar = false,
  className,
}: {
  counts: StatusCount<T>[];
  /** null is All. */
  value: T | null;
  onChange: (value: T | null) => void;
  /** When the counts don't add up to everything in the list. */
  total?: number;
  /** What the counts are of, when they aren't statuses. */
  label?: string;
  /** Adds a bar split by the counts, for a set that moves from the first status to the last. */
  bar?: boolean;
  className?: string;
}) {
  const chip = (key: string, on: boolean, pick: T | null, name: string, count: number, dot?: StatusMeaning) => (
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
      {name}
      <span className="tabular-nums text-muted-foreground">{count}</span>
    </button>
  );
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {chip("all", value === null, null, "All", total)}
        {counts.map((c) => chip(c.value, value === c.value, c.value, c.label, c.count, c.dot))}
      </div>
      {bar && <StatusBar counts={counts} />}
    </div>
  );
}
