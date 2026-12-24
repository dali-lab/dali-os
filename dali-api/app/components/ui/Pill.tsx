import type { ReactNode } from "react";
import { cn } from "~/lib/cn";
import { STATUS_DOT, type StatusMeaning } from "~/lib/status-meaning";

/** The dot alone, beside a status written as plain text. */
export function StatusMark({ meaning, className }: { meaning: StatusMeaning; className?: string }) {
  return (
    <span
      aria-hidden
      data-meaning={meaning}
      className={cn("inline-block h-[8px] w-[8px] shrink-0 rounded-full", STATUS_DOT[meaning], className)}
    />
  );
}

/** A status: a grey tag with a colored dot and its name. Without a dot it is a plain label. */
export function Pill({ dot, className, children }: { dot?: StatusMeaning; className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full bg-os-tag px-[9px] text-[12px] font-medium text-foreground",
        className,
      )}
    >
      {dot && <StatusMark meaning={dot} />}
      {children}
    </span>
  );
}
