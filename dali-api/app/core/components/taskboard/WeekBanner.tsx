import { Link } from "react-router";
import { PANE_BLEED_TOP_CLASS } from "~/components/shell/pane-gutter";
import { cn } from "~/lib/cn";
import type { ThisWeek } from "~/core/lib/this-week.server";

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const CHIP = "inline-flex min-h-[26px] items-center rounded-full border border-os-band-line bg-os-band-chip px-2.5 text-xs font-semibold text-os-on-band";

export function WeekBanner({ thisWeek }: { thisWeek: ThisWeek | null }) {
  return (
    <header className={cn("flex min-h-[176px] flex-col justify-between gap-6 bg-os-band p-6 text-os-on-band", PANE_BLEED_TOP_CLASS)}>
      <div>
        {thisWeek && <p className="text-sm font-semibold opacity-80">{thisWeek.termCode}</p>}
        <p className="text-3xl font-bold leading-10 tracking-[-0.02em]">
          {thisWeek
            ? `Week ${thisWeek.week} · ${day.format(thisWeek.startsOnMs)} – ${day.format(thisWeek.endsOnMs)}`
            : "Outside the term weeks"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {thisWeek?.milestones.length ? (
          <ul aria-label="This week's milestones" className="flex flex-wrap gap-2">
            {thisWeek.milestones.map((m) => (
              <li key={m.id} className={CHIP}>
                {m.title}
              </li>
            ))}
          </ul>
        ) : (
          <p className="opacity-80 text-sm text-muted-foreground">No milestone set for this week.</p>
        )}
        <Link to="/core/milestones" className="ml-auto text-xs font-semibold underline-offset-2 hover:underline">
          All milestones
        </Link>
      </div>
    </header>
  );
}
