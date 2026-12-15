import { cn } from "~/lib/cn";

const FILL = { accent: "bg-os-accent", success: "bg-os-green" } as const;

export function ProgressBar({
  pct,
  tone = "accent",
  className,
}: {
  pct: number;
  tone?: keyof typeof FILL;
  className?: string;
}) {
  const clamped = Math.min(100, Math.max(0, pct));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className={cn("h-1.5 overflow-hidden rounded-full bg-os-container", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-300", FILL[tone])}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
