import type { ReactNode } from "react";
import { PageTitle } from "~/components/PageTitle";
import { StatusTag } from "~/components/ui/Pill";
import { firstLetter } from "~/lib/first-letter";
import { APPLICATION_TZ } from "~/lib/timezone";
import { OfferingCoverArt } from "~/education/components/OfferingCover";
import type { CourseHeaderData } from "~/education/lib/offering-page.server";
import { scheduleSummary } from "~/education/lib/offering-schedule";
import { courseStatusWord } from "~/education/lib/studio-model";

/** "Miniseries. Fridays, 6:00 – 7:30 PM, Jan 8 – Feb 12. DALI Space" */
export function courseLine(course: Pick<CourseHeaderData, "type" | "sessions">, { zone = false } = {}): string {
  const { sessions, type } = course;
  const { range, pattern } = scheduleSummary(sessions, APPLICATION_TZ);
  const timed = pattern && /\d/.test(pattern) && zone ? `${pattern} ET` : pattern;
  const when = sessions.length === 0 ? "Dates to be announced" : [timed, range].filter(Boolean).join(", ");
  const place = sessions.find((s) => s.location)?.location;
  return [type, when, place].filter(Boolean).join(". ");
}

export function CourseHeader({
  course,
  manager = false,
  tallCover = false,
  action,
  children,
}: {
  course: CourseHeaderData;
  manager?: boolean;
  /** On a phone, the sign-up page leads with the cover instead of the small square. */
  tallCover?: boolean;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const status = courseStatusWord(course);
  const { approvedCount, capacity } = course;
  const wide = tallCover && course.coverSrc !== null;
  return (
    <header className="flex flex-col gap-4">
      {wide && <OfferingCoverArt src={course.coverSrc} className="h-36 rounded-os-card border border-border sm:hidden" />}
      <div className="flex items-start gap-4">
        <span aria-hidden className={wide ? "max-sm:hidden" : undefined}>
          <OfferingCoverArt src={course.coverSrc} className="h-14 w-14 shrink-0 rounded-os-item border border-border">
            {!course.coverSrc && (
              <span className="absolute inset-0 flex items-center justify-center text-2xl font-semibold leading-none text-foreground">
                {course.iconEmoji ?? firstLetter(course.title)}
              </span>
            )}
          </OfferingCoverArt>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <PageTitle>{course.title}</PageTitle>
            <StatusTag word={status} />
            {manager && (
              <span className="text-sm text-muted-foreground">
                {status === "Draft" ? "Only instructors and Core can see it" : `${approvedCount} of ${capacity} seats filled`}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{courseLine(course, { zone: !manager })}</p>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </header>
  );
}
