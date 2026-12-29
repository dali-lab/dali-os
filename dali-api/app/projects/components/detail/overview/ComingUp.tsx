import { Link } from "react-router";
import { SectionHeading } from "~/components/SectionHeading";
import { Card } from "~/components/ui/Card";
import { DateTile } from "~/components/ui/DateTile";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatDay, formatTimeRange } from "~/lib/display";
import type { ComingUpItem } from "~/projects/lib/overview";

export function ComingUp({ items, className }: { items: ComingUpItem[]; className?: string }) {
  const tz = useUserTimeZone();
  return (
    <section className={className}>
      <SectionHeading title="Coming up" />
      <Card className="overflow-hidden">
        {items.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nothing scheduled.</p>
        ) : (
          <ul className="py-1.5">
            {items.map((item) => (
              <li key={item.key}>
                <Link to={item.to} className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-os-hover">
                  <DateTile at={item.at} timeZone={item.kind === "epic" ? "UTC" : tz} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {item.kind === "epic" || !item.endsAt
                        ? `${formatDay(item.at, "UTC")}, epic ends`
                        : `${formatDay(item.at, tz)}, ${formatTimeRange(item.at, item.endsAt, tz)}`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
