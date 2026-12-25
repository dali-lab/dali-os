import { SectionHeading } from "~/components/SectionHeading";
import { Link } from "react-router";
import { ArrowUpCircle, CalendarClock, Check } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";

export function NeedsCoreList({
  count,
  items,
  emptyNote,
}: {
  count: number;
  items: { key: string; text: string; href: string; action: string; icon: "level-up" | "other" }[];
  emptyNote: string;
}) {
  if (items.length === 0) {
    return (
      <div className="flex items-center gap-2.5 text-sm">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-os-green text-background">
          <Check className="size-icon-sm" aria-hidden />
        </span>
        <span className="font-semibold text-foreground">Nothing needs Core.</span>
        <span className="text-muted-foreground">{emptyNote}</span>
      </div>
    );
  }
  return (
    <section className="flex flex-col gap-3" aria-label="Needs Core">
      <SectionHeading title="Needs Core" count={count} />
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li
            key={item.key}
            className="flex items-center gap-3 rounded-os-card border border-border bg-popover px-4 py-3"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-os-well text-os-accent-ink">
              {item.icon === "level-up" ? <ArrowUpCircle className="size-icon" aria-hidden /> : <CalendarClock className="size-icon" aria-hidden />}
            </span>
            <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">{item.text}</span>
            <Link to={item.href} className={buttonClasses("secondary")}>
              {item.action}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

