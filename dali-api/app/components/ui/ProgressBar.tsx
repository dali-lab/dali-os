import { cn } from "~/lib/cn";

const FILL = { accent: "bg-os-accent-ink", success: "bg-os-green", warning: "bg-os-amber", danger: "bg-destructive" } as const;

export function ProgressBar({
  pct,
  label,
  tone = "accent",
  className,
}: {
  pct: number;
  /** What is being counted, for screen readers: "Forms submitted". */
  label: string;
  tone?: keyof typeof FILL;
  className?: string;
}) {
  const clamped = Math.min(100, Math.max(0, pct));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-slide", FILL[tone])}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
