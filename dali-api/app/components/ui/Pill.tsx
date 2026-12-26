import type { ReactNode } from "react";
import { toneClass, type Tone } from "~/components/ui/tone";
import { cn } from "~/lib/cn";
import { STATUS_DOT, STATUS_WORDS, type StatusMeaning, type StatusWord } from "~/lib/status-meaning";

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

/** A status: a grey tag with a colored dot and its name. Without a dot it is a plain label. `tone` is for a judgment or a problem, never a status. */
export function Pill({
  dot,
  tone,
  className,
  children,
}: ({ dot?: StatusMeaning; tone?: undefined } | { dot?: undefined; tone?: Tone }) & { className?: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full px-[9px] text-xs font-medium",
        tone ? toneClass(tone) : "bg-os-tag text-foreground",
        className,
      )}
    >
      {dot && <StatusMark meaning={dot} />}
      {children}
    </span>
  );
}

/** A status from the shared word list, which knows its own dot. Children replace the text, as in "Paid Mar 3". */
export function StatusTag({ word, className, children }: { word: StatusWord; className?: string; children?: ReactNode }) {
  return (
    <Pill dot={STATUS_WORDS[word]} className={className}>
      {children ?? word}
    </Pill>
  );
}
