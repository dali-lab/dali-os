import { Link } from "react-router";
import { StatusBar } from "~/components/StatusCounts";
import { SectionHeading } from "~/components/SectionHeading";
import { Card } from "~/components/ui/Card";
import { Pill, StatusMark } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { formatDateShort } from "~/lib/display";
import type { SprintPulse as Pulse } from "~/projects/lib/overview";
import { StatusDot, TASK_STATUS_MEANING } from "~/projects/progress/PropertyChip";
import { boardSideHref } from "~/projects/progress/state";

function daysLeft(days: number): string {
  if (days === 0) return "last day";
  return `${days} ${days === 1 ? "day" : "days"} left`;
}

export function SprintPulse({ projectId, pulse, userId, className }: { projectId: string; pulse: Pulse; userId: string; className?: string }) {
  const { sprint, done, total, overdue, mine, mineTotal } = pulse;
  const board = `/projects/${projectId}?tab=progress`;
  const counts = pulse.counts.map((c) => ({ ...c, dot: TASK_STATUS_MEANING[c.value] }));
  return (
    <section className={className}>
      <SectionHeading
        title={sprint ? "This sprint" : "Tasks"}
        hint={sprint && `Sprint ${sprint.number}, ${daysLeft(sprint.daysLeft)}`}
        link={{ label: "Open board", to: board }}
      />
      <Card>
        {total === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No tasks yet.</p>
        ) : (
          <div className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-baseline gap-2 text-sm text-muted-foreground">
                <span className="text-3xl font-bold tabular-nums text-foreground">{done}</span>
                {done === total ? `of ${total} done. That's everything.` : `of ${total} done`}
              </p>
              {overdue > 0 && <Pill tone="danger">{overdue} overdue</Pill>}
            </div>
            <StatusBar counts={counts} />
            <ul aria-label="Tasks by status" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {counts.map((c) => (
                <li key={c.value} className="flex items-center gap-1.5">
                  <StatusMark meaning={c.dot} />
                  {c.label} <span className="tabular-nums text-foreground">{c.count}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {mine.length > 0 && (
          <div className="border-t border-border pb-2 pt-3">
            <div className="flex items-center justify-between gap-3 px-4 pb-1">
              <h3 className="text-xs font-semibold text-muted-foreground">Your tasks</h3>
              {mineTotal > mine.length && (
                <Link to={`${board}&view=list&sprint=all&owner=${encodeURIComponent(userId)}`} className="text-xs font-semibold text-os-accent-ink hover:underline">
                  See all {mineTotal}
                </Link>
              )}
            </div>
            <ul>
              {mine.map((t) => (
                <li key={t.id}>
                  <Link
                    to={boardSideHref(projectId, "Standard", { type: "task", id: t.id })}
                    className="flex min-h-[36px] items-center gap-2.5 px-4 py-1.5 text-sm transition-colors hover:bg-os-hover touch:min-h-[40px]"
                  >
                    <StatusDot status={t.status} />
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">{t.title}</span>
                    {t.dueAt && (
                      <span className={cn("shrink-0 text-xs", t.overdue ? "text-destructive" : "text-muted-foreground")}>
                        {t.overdue && "Overdue, "}
                        {formatDateShort(t.dueAt, "UTC")}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </section>
  );
}
