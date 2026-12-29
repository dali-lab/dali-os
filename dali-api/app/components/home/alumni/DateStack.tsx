import { formatInTimeZone } from "~/lib/timezone";

/** The month over the day, in one column down every list on Home. */
export function DateStack({ at, tz }: { at: string; tz: string }) {
  return (
    <time dateTime={at} className="flex w-10 shrink-0 flex-col">
      <span className="text-xs font-semibold text-muted-foreground">
        {formatInTimeZone(at, tz, { month: "short" })}
      </span>
      <span className="text-lg font-bold leading-6 tabular-nums text-foreground">
        {formatInTimeZone(at, tz, { day: "numeric" })}
      </span>
    </time>
  );
}
