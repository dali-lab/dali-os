import { Link } from "react-router";
import { SectionHeading } from "~/components/SectionHeading";
import { buttonClasses } from "~/components/ui/Button";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { cn } from "~/lib/cn";
import { formatDateTime, formatDeadline, formatSessionWhen } from "~/lib/display";
import { attendanceCopy } from "~/education/lib/session-time";

export type StudentDashboardData = {
  openCheckIns: {
    sessionId: string;
    offeringTitle: string;
    sessionLabel: string;
    datetime: string | Date;
    endsAt: string | Date | null;
  }[];
  dueSoon: {
    assignmentId: string;
    offeringId: string | null;
    offeringTitle: string;
    title: string;
    dueAt: string | Date | null;
  }[];
  myCourses: {
    offeringId: string;
    title: string;
    type: string;
    attended: number;
    held: number;
    total: number;
    nextSessionAt: string | Date | null;
    isPast: boolean;
  }[];
};

export type StudentDashboardPaths = {
  course: (offeringId: string) => string;
  checkIn: (sessionId: string) => string;
  assignment: (offeringId: string, assignmentId: string) => string;
};

export function StudentDashboard({
  dashboard,
  paths,
}: {
  dashboard: StudentDashboardData;
  paths: StudentDashboardPaths;
}) {
  const { openCheckIns, dueSoon, myCourses } = dashboard;
  const active = myCourses.filter((c) => !c.isPast);
  const hasNext = openCheckIns.length > 0 || dueSoon.length > 0;

  return (
    <div className="flex flex-col gap-8">
      {hasNext && (
        <section className="flex flex-col gap-3">
          <SectionHeading title="What's next" />
          <ul className={ROWS_CLASS}>
            {openCheckIns.map((c) => (
              <li
                key={c.sessionId}
                className={cn(ROW_CLASS, "flex flex-wrap items-center justify-between gap-3 px-5 py-3")}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    Check in to {c.sessionLabel}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {c.offeringTitle}, {formatSessionWhen(c.datetime, c.endsAt)} ET
                  </p>
                </div>
                <Link to={paths.checkIn(c.sessionId)} className={buttonClasses("primary")}>
                  Check in
                </Link>
              </li>
            ))}
            {dueSoon.slice(0, 6).map((a) => {
              const overdue = a.dueAt != null && new Date(a.dueAt) < new Date();
              return (
                <li
                  key={a.assignmentId}
                  className={cn(ROW_CLASS, "flex flex-wrap items-center justify-between gap-3 px-5 py-3")}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{a.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {a.offeringTitle},{" "}
                      <span className={overdue ? "font-medium text-destructive" : ""}>
                        {a.dueAt ? `due ${formatDeadline(a.dueAt)}` : "no due date"}
                      </span>
                    </p>
                  </div>
                  {a.offeringId && (
                    <Link
                      to={paths.assignment(a.offeringId, a.assignmentId)}
                      className={buttonClasses("secondary")}
                    >
                      Open
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {active.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeading title="My courses" />
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {active.map((c) => {
              const pct = c.held > 0 ? Math.round((c.attended / c.held) * 100) : 0;
              return (
                <Link
                  key={c.offeringId}
                  to={paths.course(c.offeringId)}
                  className="flex flex-col gap-3 rounded-os-card bg-card p-5 transition-colors hover:bg-os-card-hover border border-border"
                >
                  <div>
                    <p className="text-base font-semibold text-foreground">{c.title}</p>
                    <p className="text-sm text-muted-foreground">{c.type}</p>
                  </div>
                  {c.total > 0 ? (
                    <div>
                      <ProgressBar label={`${c.title} attendance`} pct={pct} />
                      <p className="mt-1.5 text-sm text-muted-foreground">
                        {attendanceCopy(
                          { present: c.attended, excused: 0, held: c.held, total: c.total },
                          "ratio",
                        )}
                        {c.held > 0 ? " attended" : ""}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No sessions scheduled yet</p>
                  )}
                  {c.nextSessionAt && (
                    <p className="text-sm font-medium text-foreground">
                      Next session {formatDateTime(c.nextSessionAt)} ET
                    </p>
                  )}
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
