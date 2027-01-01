import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronDown } from "lucide-react";
import { SectionHeading } from "~/components/SectionHeading";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { useIsMobile } from "~/hooks/useIsMobile";
import { cn } from "~/lib/cn";
import { formatDateShort, formatDeadline, formatTimeRange } from "~/lib/display";
import { APPLICATION_TZ, APPLICATION_TZ_LABEL } from "~/lib/timezone";
import { CoinBadge } from "~/components/alumni-game/CoinBadge";
import { ApplicationStatusNotice } from "~/education/components/ApplicationStatusNotice";
import { CourseHeader } from "~/education/components/course/CourseHeader";
import { FactRows, sessionName } from "~/education/components/course/parts";
import { WithdrawCourse } from "~/education/components/course/WithdrawCourse";
import { OfferingPhotoGallery, type OfferingPhoto } from "~/education/components/OfferingPhotos";
import type { CourseHeaderData } from "~/education/lib/offering-page.server";
import { scheduleSummary, sessionDay } from "~/education/lib/offering-schedule";
import type { OfferingStatus, OfferingType } from "~/generated/prisma/enums";
import { isSessionPast } from "~/education/lib/session-time";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function About({ html }: { html: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const prose = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    if (!el || !prose.current || expanded) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(prose.current);
    return () => observer.disconnect();
  }, [html, expanded]);
  if (!html) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionHeading title="About this course" />
      <div className="rounded-os-card border border-border bg-card px-5 py-4">
        <div ref={body} className={cn("relative", !expanded && "max-h-80 overflow-hidden")}>
          <div ref={prose} className="prose prose-sm dark:prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: html }} />
          {!expanded && overflows && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-card to-transparent" />
          )}
        </div>
        {overflows && (
          <Button variant="ghost" className="-ml-2 mt-2" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show less" : "Read more"}
            <ChevronDown className={cn("size-icon-sm transition-transform", expanded && "rotate-180")} aria-hidden />
          </Button>
        )}
      </div>
    </section>
  );
}

/** A section with its heading, which folds away on a phone. */
function PhoneFold({ title, count, hint, children }: { title: string; count?: number; hint?: string; children: ReactNode }) {
  const phone = useIsMobile();
  const [open, setOpen] = useState(false);
  if (!phone) {
    return (
      <section className="flex flex-col gap-3">
        <SectionHeading title={title} count={count} hint={hint} />
        {children}
      </section>
    );
  }
  return (
    <section className="overflow-hidden rounded-os-card border border-border bg-card">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-[48px] w-full items-center gap-2 px-4 text-left text-base font-semibold text-foreground"
        >
          {title}
          {count !== undefined && <span className="text-sm font-normal tabular-nums text-muted-foreground">{count}</span>}
          <ChevronDown className={cn("ml-auto size-icon text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </h2>
      {open && <div className="border-t border-border [&>*]:rounded-none [&>*]:border-0">{children}</div>}
    </section>
  );
}

export type SignUpPageOffering = {
  id: string;
  title: string;
  type: OfferingType;
  status: OfferingStatus;
  photos: OfferingPhoto[];
  registrationClosesAt: string | Date;
  requiresReview?: boolean;
  sessions: {
    id: string;
    sequence: number;
    title: string | null;
    datetime: string | Date;
    endsAt: string | Date;
    location: string | null;
  }[];
  instructors: { userId: string; name: string; photoUrl: string | null }[];
};

export function deadlineLabel(msLeft: number, verb: string): string {
  if (msLeft < HOUR_MS) return `Last hour to ${verb}`;
  if (msLeft < DAY_MS) {
    const hours = Math.floor(msLeft / HOUR_MS);
    return `Last day to ${verb}, ${hours} hour${hours === 1 ? "" : "s"} left`;
  }
  const days = Math.ceil(msLeft / DAY_MS);
  return `${days} day${days === 1 ? "" : "s"} left to ${verb}`;
}

export function OfferingSignUpPage({
  course,
  offering,
  descriptionHtml,
  myStatus,
  myWaitlistRank = null,
  isManager,
  canApply,
  signUpsOpen,
  opensAt = null,
  now: loadedAt,
  base,
  headerAction,
}: {
  course: CourseHeaderData;
  offering: SignUpPageOffering;
  descriptionHtml: string;
  myStatus: string | null;
  myWaitlistRank?: number | null;
  isManager: boolean;
  canApply: boolean;
  signUpsOpen: boolean;
  opensAt?: string | Date | null;
  now?: string;
  base: "/education" | "/portal/education";
  headerAction?: ReactNode;
}) {
  const now = loadedAt ? new Date(loadedAt) : new Date();
  const { sessions } = offering;
  const n = sessions.length;
  const closes = new Date(offering.registrationClosesAt);
  const reviewed = offering.requiresReview === true;
  const full = course.approvedCount >= course.capacity;
  const signedUp = myStatus === "Submitted" || myStatus === "Approved" || myStatus === "Waitlisted";
  const verb = reviewed ? "apply" : "sign up";
  const applyLabel =
    myStatus === "Submitted" ? (reviewed ? "Edit application" : "Edit sign-up") : reviewed ? "Apply" : full ? "Join the waitlist" : "Sign up";
  const canSignUp = canApply && myStatus !== "Approved" && myStatus !== "Waitlisted";
  const range = scheduleSummary(sessions, APPLICATION_TZ).range;
  const facts: [string, ReactNode][] = [
    ["Seats", full ? (reviewed ? "Full" : "Full, with a waitlist") : `${course.capacity - course.approvedCount} of ${course.capacity} left`],
    ["Sessions", n === 0 ? "To be announced" : `${n}, ${range}`],
  ];

  const signUp = (
    <section aria-label="Sign up" className="flex flex-col gap-4 rounded-os-card border border-border bg-card p-5">
      <div>
        <p className="font-semibold text-foreground">
          {signUpsOpen
            ? deadlineLabel(closes.getTime() - now.getTime(), verb)
            : opensAt
              ? `Sign-up opens ${formatDateShort(opensAt, APPLICATION_TZ)}`
              : "Sign-up is closed"}
        </p>
        {(signUpsOpen || opensAt) && (
          <p className="mt-0.5 text-sm text-muted-foreground">
            {signUpsOpen ? `Closes ${formatDeadline(closes)}` : `Opens ${formatDeadline(opensAt!)}`}
          </p>
        )}
      </div>
      <FactRows rows={facts} />
      <ApplicationStatusNotice status={myStatus} waitlistRank={myWaitlistRank} canApply={canApply} />
      {canSignUp && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Link to={`${base}/${offering.id}/apply`} className={buttonClasses(myStatus === "Submitted" ? "secondary" : "primary", "md", "w-full")}>
              {applyLabel}
            </Link>
            {!isManager && <CoinBadge reason="workshop" />}
          </div>
          {myStatus !== "Submitted" && !(reviewed && !full) && (
            <p className="text-sm text-muted-foreground">
              {reviewed
                ? "An instructor reads each application and can add you to the waitlist."
                : full
                  ? "You move in if a seat opens before sign-up closes, and you get a notification."
                  : n > 1
                    ? "One sign-up covers every session."
                    : "Your seat is saved as soon as you sign up."}
            </p>
          )}
        </div>
      )}
      {signedUp && (
        <WithdrawCourse title={offering.title} status={myStatus as "Submitted" | "Approved" | "Waitlisted"} sessions={sessions} now={now} />
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-6">
      <CourseHeader course={course} tallCover action={headerAction} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_304px]">
        <div className="flex min-w-0 flex-col gap-6 max-lg:contents">
          <div className="max-lg:order-2">
            <About html={descriptionHtml} />
          </div>
          <div className="max-lg:order-3">
            <PhoneFold title="Sessions" count={n} hint={n > 1 ? "with one sign-up" : undefined}>
              {n === 0 ? (
                <p className="rounded-os-card border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
                  Session times will be posted here.
                </p>
              ) : (
                <ol className={ROWS_CLASS}>
                  {sessions.map((s) => (
                    <li
                      key={s.id}
                      className={cn(ROW_CLASS, "flex items-center gap-4 px-5 py-3 text-sm", isSessionPast(s, now) && "[&_span]:text-os-muted")}
                    >
                      <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{s.sequence}</span>
                      <span className="min-w-0 flex-1 truncate font-medium text-foreground">{sessionName(s)}</span>
                      <span className="shrink-0 text-right text-muted-foreground">
                        {sessionDay(s.datetime, APPLICATION_TZ)}
                        <span className="block text-xs sm:ml-2 sm:inline sm:text-sm">
                          {formatTimeRange(s.datetime, s.endsAt, APPLICATION_TZ)} {APPLICATION_TZ_LABEL}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </PhoneFold>
          </div>
          {offering.photos.length > 0 && (
            <div className="max-lg:order-5">
              <OfferingPhotoGallery photos={offering.photos} />
            </div>
          )}
        </div>
        <aside className="flex min-w-0 flex-col gap-6 max-lg:contents lg:sticky lg:top-[calc(var(--os-shell-header-h,0px)+1.5rem)]">
          <div className="max-lg:order-1">{signUp}</div>
          {offering.instructors.length > 0 && (
            <div className="max-lg:order-4">
              <PhoneFold title="Taught by">
                <ul className="flex flex-col gap-3 rounded-os-card border border-border bg-card p-4">
                  {offering.instructors.map((i) => (
                    <li key={i.userId} className="flex items-center gap-3">
                      <Avatar photoUrl={i.photoUrl} name={i.name} size="sm" />
                      <span className="text-sm font-medium text-foreground">{i.name}</span>
                    </li>
                  ))}
                </ul>
              </PhoneFold>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
