import { Link } from "react-router";
import { ArrowUpCircle, CalendarClock, Check } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";

export function SectionLabel({ children, note }: { children: string; note?: string }) {
  return (
    <h2 className="flex items-baseline gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {children}
      {note && <span className="font-normal normal-case tracking-normal text-os-muted">{note}</span>}
    </h2>
  );
}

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
      <SectionLabel note={String(count)}>Needs Core</SectionLabel>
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

