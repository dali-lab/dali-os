import { Form, Link } from "react-router";
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, Clock, MapPin } from "lucide-react";
import type { OfferingStatus, OfferingType } from "~/generated/prisma/enums";
import { StatusBadge } from "~/education/components/OfferingCard";
import { OfferingCoverArt } from "~/education/components/OfferingCover";
import { OfferingPhotoGallery, type OfferingPhoto } from "~/education/components/OfferingPhotos";
import { Avatar } from "~/components/ui/Avatar";
import { buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { isSessionPast } from "~/education/lib/session-time";
import { scheduleSummary, sessionDay } from "~/education/lib/offering-schedule";

const DAY_MS = 86_400_000;

function FactCard({
  icon: Icon,
  title,
  detail,
}: {
  icon: typeof CalendarDays;
  title: string;
  detail?: string | null;
}) {
  return (
    <div className="flex items-center gap-3 rounded-os-card bg-os-card px-4 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-os-item bg-background text-[color:var(--os-accent-ink)]">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="truncate font-semibold text-foreground">{title}</p>
        {detail && <p className="truncate text-sm text-os-grey">{detail}</p>}
      </div>
    </div>
  );
}

function About({ html }: { html: string }) {
  const chrome = useOsChrome();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    if (el) setOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [html]);
  if (!html) return null;
  const clamped = !expanded && overflows;
  return (
    <section className={chrome.sectionShell}>
      <h2 className={chrome.sectionTitle}>About</h2>
      <div ref={body} className={cn("relative", !expanded && "max-h-56 overflow-hidden")}>
        <div
          className="prose prose-sm dark:prose-invert max-w-none"
          dangerouslySetInnerHTML={{ __html: html }}
        />
        {clamped && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-background to-transparent" />
        )}
      </div>
      {overflows && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex w-fit items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-os-hover"
        >
          {expanded ? "Show less" : "Read more"}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")} aria-hidden />
        </button>
      )}
    </section>
  );
}

export type SignUpPageOffering = {
  id: string;
  title: string;
  type: OfferingType;
  status: OfferingStatus;
  coverSrc: string | null;
  photos: OfferingPhoto[];
  registrationClosesAt: string | Date;
  sessions: {
    id: string;
    sequence: number;
    title: string | null;
    datetime: string | Date;
    endsAt: string | Date | null;
    location: string | null;
  }[];
  instructors: { userId: string; name: string; photoUrl: string | null }[];
};

export function OfferingSignUpPage({
  offering,
  descriptionHtml,
  myStatus,
  isManager,
  canApply,
  signUpsOpen,
  base,
  canViewMaterials = false,
}: {
  offering: SignUpPageOffering;
  descriptionHtml: string;
  myStatus: string | null;
  isManager: boolean;
  canApply: boolean;
  signUpsOpen: boolean;
  base: "/education" | "/portal/education";
  canViewMaterials?: boolean;
}) {
  const tz = useUserTimeZone();
  const confirmSubmit = useConfirmSubmit();
  const chrome = useOsChrome();
  const now = new Date();
  const sessions = offering.sessions;
  const n = sessions.length;
  const multiSession = n > 1;
  const schedule = scheduleSummary(sessions, tz);
  const location = sessions.find((s) => s.location)?.location ?? null;
  const closes = new Date(offering.registrationClosesAt);
  const daysLeft = Math.max(0, Math.ceil((closes.getTime() - now.getTime()) / DAY_MS));
  const closesLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: tz,
  }).format(closes);
  const signedUp = myStatus === "Submitted" || myStatus === "Approved" || myStatus === "Waitlisted";
  const signUpLabel = multiSession ? `Sign up for all ${n} sessions` : "Sign up";

  const deadline = signUpsOpen && (
    <div className="flex items-center justify-between gap-3 bg-[color:var(--os-accent-ink)] px-5 py-2.5 text-sm font-semibold text-background">
      <span className="flex items-center gap-2">
        <Clock className="h-4 w-4" aria-hidden />
        {daysLeft === 0 ? "Last day to sign up" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left to sign up`}
      </span>
      <span>Closes {closesLabel}</span>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <Link
        to={base === "/education" ? "/education/offerings" : "/portal/education?tab=browse"}
        className="flex w-fit items-center gap-1 text-sm text-os-grey hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
        All workshops and miniseries
      </Link>

      {offering.coverSrc ? (
        <div className="overflow-hidden rounded-os-card">
          <OfferingCoverArt src={offering.coverSrc} className="h-[160px] sm:h-[200px]" />
          {deadline}
        </div>
      ) : (
        deadline && <div className="overflow-hidden rounded-os-card">{deadline}</div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="flex min-w-0 flex-col gap-6">
          <header className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Pill size="sm" outline>
                {offering.type} · {n} session{n === 1 ? "" : "s"}
              </Pill>
              {offering.status !== "Published" && <StatusBadge status={offering.status} />}
            </div>
            <h1 className={chrome.pageTitle}>
              {offering.title}
            </h1>
            <div className="grid gap-3 sm:grid-cols-2">
              <FactCard icon={CalendarDays} title={schedule.range} detail={schedule.pattern} />
              <FactCard icon={MapPin} title={location ?? "Location to be announced"} />
            </div>
          </header>

          <About html={descriptionHtml} />

          <OfferingPhotoGallery photos={offering.photos} />

          <section className={chrome.sectionShell}>
            <h2 className={chrome.sectionTitle}>
              {multiSession ? `${n} sessions, one sign-up` : "Session"}
            </h2>
            {n === 0 ? (
              <p className="text-sm text-os-grey">Session times will be posted here.</p>
            ) : (
              <ol className="divide-y divide-border rounded-os-card bg-os-card px-4">
                {sessions.map((s) => (
                  <li
                    key={s.id}
                    className={cn("flex items-center gap-3 py-3", isSessionPast(s, now) && "opacity-60")}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-background text-[11px] font-semibold text-os-grey">
                      {s.sequence}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                      {s.title ?? `Session ${s.sequence}`}
                    </span>
                    <span className="shrink-0 text-sm text-os-grey">{sessionDay(s.datetime, tz)}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {offering.instructors.length > 0 && (
            <section className={chrome.sectionShell}>
              <h2 className={chrome.sectionTitle}>Taught by</h2>
              <div className="flex flex-wrap gap-2">
                {offering.instructors.map((i) => (
                  <span
                    key={i.userId}
                    className="flex items-center gap-2 rounded-full bg-os-card py-1.5 pl-1.5 pr-4"
                  >
                    <Avatar photoUrl={i.photoUrl} name={i.name} size="sm" />
                    <span className="text-sm font-medium text-foreground">{i.name}</span>
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-3 rounded-os-card bg-os-card p-4 lg:sticky lg:top-6">
          <div>
            <p className="font-semibold text-foreground">{schedule.range}</p>
            <p className="text-sm text-os-grey">
              {[schedule.pattern, location].filter(Boolean).join(" · ")}
            </p>
          </div>
          {n > 0 && (
            <div className="flex items-center gap-3 rounded-os-item bg-background p-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-os-item bg-os-well font-semibold text-[color:var(--os-accent-ink)]">
                {n}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {n} session{n === 1 ? "" : "s"}
                </p>
                <p className="truncate text-xs text-os-grey">{schedule.patternWithRange}</p>
              </div>
            </div>
          )}
          <div className="flex flex-col gap-2">
            {isManager && (
              <Link to={`/education/manage/${offering.id}`} className={buttonClasses("primary", "sm", "w-full justify-center")}>
                Manage
              </Link>
            )}
            {myStatus === "Approved" && (
              <Link to={`${base}/${offering.id}/hub`} className={buttonClasses("primary", "sm", "w-full justify-center")}>
                Open course hub
              </Link>
            )}
            {signedUp && myStatus !== "Submitted" ? (
              <span className={cn(buttonClasses("secondary", "sm", "w-full justify-center"), "pointer-events-none")} aria-disabled>
                {myStatus === "Waitlisted" ? "On the waitlist" : "Signed up"}
              </span>
            ) : canApply ? (
              <Link
                to={`${base}/${offering.id}/apply`}
                className={buttonClasses(isManager ? "secondary" : "primary", "sm", "w-full justify-center")}
              >
                <CalendarDays className="h-4 w-4" aria-hidden />
                {myStatus === "Submitted" ? "Edit sign-up" : signUpLabel}
              </Link>
            ) : (
              !signedUp &&
              !isManager && (
                <span
                  className={cn(buttonClasses("secondary", "sm", "w-full justify-center"), "pointer-events-none opacity-60")}
                  aria-disabled
                >
                  Sign-ups closed
                </span>
              )
            )}
            {canViewMaterials && (
              <Link
                to={`${base}/${offering.id}/hub`}
                className={buttonClasses("ghost", "sm", "w-full justify-center")}
              >
                View course materials
              </Link>
            )}
            {signedUp && (
              <Form
                method="post"
                onSubmit={confirmSubmit({
                  title: "Withdraw from this offering?",
                  description:
                    myStatus === "Approved"
                      ? "Your seat opens up for the next person on the waitlist."
                      : "This removes your sign-up. You can sign up again while sign-ups are open.",
                  confirmLabel: "Withdraw",
                  tone: "destructive",
                })}
              >
                <input type="hidden" name="intent" value="withdraw" />
                <button type="submit" className={buttonClasses("ghost", "sm", "w-full justify-center")}>
                  Withdraw
                </button>
              </Form>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
