import { cn } from "~/lib/cn";

/** A grey stand-in for something still loading. Give it the size of the real thing. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("os-skeleton", className)} />;
}

const TITLES = ["w-2/5", "w-1/2", "w-1/3", "w-[45%]"];

/** A list on its way: rows with a title, a line under it and a tag at the end. */
export function SkeletonRows({
  rows = 4,
  label = "Loading",
  lines = 2,
  className,
}: {
  rows?: number;
  label?: string;
  /** 1 for rows that are a single line. */
  lines?: 1 | 2;
  className?: string;
}) {
  return (
    <div role="status" aria-label={label} className={cn("flex w-full flex-col divide-y divide-border", className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={cn("flex items-center gap-4", lines === 1 ? "h-9" : "h-[50px]")}>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton className={cn("h-2.5", TITLES[i % TITLES.length])} />
            {lines === 2 && <Skeleton className="h-2 w-1/4" />}
          </div>
          <Skeleton className="h-[18px] w-16" />
        </div>
      ))}
    </div>
  );
}

/** Text on its way, such as a document or an article. */
export function SkeletonText({ lines = 4, label = "Loading", className }: { lines?: number; label?: string; className?: string }) {
  return (
    <div role="status" aria-label={label} className={cn("flex w-full flex-col gap-3", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3", i === 0 ? "w-1/2" : i === lines - 1 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  );
}
