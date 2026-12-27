import { useEffect, useRef, useState } from "react";
import { cn } from "~/lib/cn";

export const TRACE_LENGTH = 28;
const TRACE_INTERVAL_MS = 120;

/** Appends one sample, dropping the oldest, so the history always holds the
 *  last `length` readings. */
export function pushLevel(history: number[], level: number, length = TRACE_LENGTH): number[] {
  const clamped = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
  return [...history.slice(Math.max(0, history.length - length + 1)), clamped];
}

/** The input level over the last few seconds: one reading per tick, newest on
 *  the right. Silence draws a flat line, speech draws what was actually said. */
export function useLevelHistory(level: number, length = TRACE_LENGTH, everyMs = TRACE_INTERVAL_MS): number[] {
  const latest = useRef(level);
  latest.current = level;
  const [history, setHistory] = useState<number[]>(() => Array.from({ length }, () => 0));
  useEffect(() => {
    const id = setInterval(() => setHistory((h) => pushLevel(h, latest.current, length)), everyMs);
    return () => clearInterval(id);
  }, [length, everyMs]);
  return history;
}

/** A rolling trace of a live input level, drawn from real samples. */
export function LevelTrace({ level, className }: { level: number; className?: string }) {
  const history = useLevelHistory(level);
  return (
    <span data-testid="level-trace" className={cn("flex h-5 min-w-0 flex-1 items-center gap-[2px]", className)} aria-hidden>
      {history.map((v, i) => (
        <span
          key={i}
          data-level={v.toFixed(2)}
          className="flex-1 rounded-full bg-os-accent"
          style={{
            height: `${Math.max(8, Math.round(v * 100))}%`,
            // Older readings fade toward the left so the trace reads as time.
            opacity: 0.25 + 0.75 * ((i + 1) / history.length),
          }}
        />
      ))}
    </span>
  );
}
