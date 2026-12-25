import { formatDay } from "~/lib/display";
import { Link } from "react-router";
import { FileText } from "lucide-react";
import { itemsFor, type MilestoneItem } from "~/core/lib/milestones";
import { cn } from "~/lib/cn";
import type { MilestonesPageData } from "./MilestonesPage";
import { SectionHeading } from "~/components/SectionHeading";

export function SideCards({
  page,
  week,
  items,
  onSelect,
}: {
  page: MilestonesPageData;
  week: number;
  items: MilestoneItem[];
  onSelect: (week: number) => void;
}) {
  const notes = (page.meetingNotes ?? []).filter((n) => n.week === week);
  const card = "flex flex-col gap-2 rounded-os-card border border-border bg-card p-4";
  const previousItems = (page.previousTermItems ?? []).filter((i) => i.week === week);
  const next = [week + 1, week + 2].filter((w) => w <= 10);
  return (
    <aside className="flex flex-col gap-4">
      <section className="flex flex-col gap-2" data-meeting-notes>
        <SectionHeading title="Core meeting notes" />
        <div className={card}>
        {notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No Core meeting notes this week.</p>
        ) : (
          notes.map((n) => (
            <Link
              key={n.id}
              to={`/documents/${n.id}`}
              className="-mx-2 flex items-start gap-2 rounded-md px-2 py-1 transition-colors hover:bg-os-hover"
            >
              <FileText aria-hidden className="mt-0.5 size-icon shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm text-foreground">{n.meetingTitle}</span>
                <span className="text-xs text-muted-foreground">{formatDay(new Date(n.occurredMs), "UTC")}</span>
              </span>
            </Link>
          ))
        )}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <SectionHeading title="Next up" />
        <div className={card}>
        {next.length === 0 && <p className="text-sm text-os-muted">This is the last week.</p>}
        {next.map((w) => {
          const ms = itemsFor(items, w, "Milestone");
          return (
            <button
              key={w}
              type="button"
              data-next-week={w}
              onClick={() => onSelect(w)}
              aria-label={`Open week ${w}`}
              className="-mx-2 flex flex-col rounded-md px-2 py-1 text-left transition-colors hover:bg-os-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="text-sm font-semibold text-foreground">Week {w}</span>
              {ms.length === 0 ? (
                <span className="text-xs text-muted-foreground">No milestones</span>
              ) : (
                ms.map((m) => (
                  <span key={m.id} className="text-xs text-muted-foreground">
                    {m.title}
                  </span>
                ))
              )}
            </button>
          );
        })}
        </div>
      </section>
      <section className="flex flex-col gap-2" data-last-term>
        <SectionHeading title="Same week last term" />
        <div className={card}>
        {page.previousTerm && (
          <p className="text-sm font-semibold text-foreground">
            Week {week}, {page.previousTerm.code}
          </p>
        )}
        {!page.previousTerm && <p className="text-sm text-muted-foreground">No earlier term.</p>}
        {page.previousTerm && previousItems.length === 0 && <p className="text-sm text-muted-foreground">Nothing planned.</p>}
        {(["Milestone", "Plan"] as const).map((kind) =>
          previousItems
            .filter((i) => i.kind === kind)
            .map((i) => (
              <p key={i.id} className={cn("text-xs", kind === "Plan" ? "text-os-muted" : "text-muted-foreground")}>
                {i.title}
              </p>
            )),
        )}
        </div>
      </section>
    </aside>
  );
}
