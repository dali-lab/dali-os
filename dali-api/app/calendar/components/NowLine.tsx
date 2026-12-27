import { cn } from "~/lib/cn";

/** Where the time is now, on any hour grid. */
export function NowLine({ top, className }: { top: number; className?: string }) {
  return (
    <div
      role="img"
      aria-label="Current time"
      className={cn("pointer-events-none absolute inset-x-0 z-[3] h-0.5 bg-destructive", className)}
      style={{ top }}
    />
  );
}
