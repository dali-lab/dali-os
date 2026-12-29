import { Link } from "react-router";
import { SectionHeading } from "~/components/SectionHeading";
import { buttonClasses } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { DateTile } from "~/components/ui/DateTile";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { formatDay, formatTimeOnly, formatWeekday } from "~/lib/display";
import type { ScheduleItem } from "~/projects/lib/overview";
import { SECTION } from "./section";

function when(item: ScheduleItem, tz: string): string {
  const weekday = formatWeekday(item.at, tz);
  if (item.allDay) return item.weekly ? `Every ${weekday}` : formatDay(item.at, tz);
  const day = item.weekly ? `${weekday}s` : formatDay(item.at, tz);
  return [day, formatTimeOnly(item.at, tz), item.note].filter(Boolean).join(", ");
}

function Entry({ item, showActions }: { item: ScheduleItem; showActions: boolean }) {
  const viewerZone = useUserTimeZone();
  const tz = item.allDay ? "UTC" : viewerZone;
  const row = "flex items-center gap-3 px-4 py-2";
  const inside = (
    <>
      <DateTile at={item.at} timeZone={tz} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
        <span className="block text-xs text-muted-foreground">{when(item, tz)}</span>
      </span>
    </>
  );
  return (
    <li>
      {item.href ? (
        <Link to={item.href} className={cn(row, "transition-colors hover:bg-os-hover")}>
          {inside}
        </Link>
      ) : (
        <div className={row}>{inside}</div>
      )}
      {showActions && (item.joinUrl || item.notesHref) && (
        <div className="flex flex-wrap gap-2 pb-2 pl-[73px] pr-4">
          {item.joinUrl && (
            <a href={item.joinUrl} target="_blank" rel="noreferrer" className={buttonClasses("secondary", "sm")}>
              Join video
            </a>
          )}
          {item.notesHref && (
            <Link to={item.notesHref} className={buttonClasses("secondary", "sm")}>
              Open notes
            </Link>
          )}
        </div>
      )}
    </li>
  );
}

export function Schedule({ items, className }: { items: ScheduleItem[]; className?: string }) {
  const next = items.find((i) => !i.allDay);
  return (
    <section className={cn(SECTION, className)}>
      <SectionHeading title="Schedule" />
      <Card className="overflow-hidden">
        {items.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nothing scheduled.</p>
        ) : (
          <ul className="py-1.5" aria-label="Schedule">
            {items.map((item) => (
              <Entry key={item.key} item={item} showActions={item === next} />
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
