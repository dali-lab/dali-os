import { Link } from "react-router";
import { Users } from "lucide-react";
import { SectionHeading } from "~/components/SectionHeading";
import { Avatar } from "~/components/ui/Avatar";
import { Card } from "~/components/ui/Card";
import { cn } from "~/lib/cn";
import { relativeTime } from "~/lib/relative-time";
import type { NewsItem } from "~/projects/lib/overview";
import { ROW_HOVER, SECTION } from "./section";

export function WhatsNew({ items, className }: { items: NewsItem[]; className?: string }) {
  const row = "flex items-center gap-3 px-4 py-2";
  return (
    <section className={cn(SECTION, className)}>
      <SectionHeading title="What's new" />
      <Card className="overflow-hidden">
        {items.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">Nothing new in the last 30 days.</p>
        ) : (
          <ul className="py-1.5" aria-label="What's new">
            {items.map((n) => {
              const inside = (
                <>
                  {n.person ? (
                    <Avatar photoUrl={n.person.photoUrl} name={n.person.name} size="sm" />
                  ) : (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      <Users className="size-icon-sm" aria-hidden />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{n.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{n.detail}</span>
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{relativeTime(n.at)}</span>
                </>
              );
              return (
                <li key={n.key}>
                  {n.href ? (
                    <Link to={n.href} className={cn(row, ROW_HOVER)}>
                      {inside}
                    </Link>
                  ) : (
                    <div className={row}>{inside}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </section>
  );
}
