import { Link, useFetcher } from "react-router";
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, Clock, MapPin } from "lucide-react";
import { BackLink } from "~/components/ui/BackLink";
import type { OfferingStatus, OfferingType } from "~/generated/prisma/enums";
import { StatusBadge } from "~/education/components/OfferingCard";
import { OfferingCoverArt } from "~/education/components/OfferingCover";
import { OfferingPhotoGallery, type OfferingPhoto } from "~/education/components/OfferingPhotos";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { useDialog } from "~/components/ui/dialog";
import { ApplicationStatusNotice } from "~/education/components/ApplicationStatusNotice";
import { formatDateShort } from "~/lib/display";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { isSessionPast } from "~/education/lib/session-time";
import { DROP_AFTER_START_MESSAGE, enrolledDropLocked, firstSessionStart } from "~/education/lib/withdraw-rules";
import { scheduleSummary, sessionDay } from "~/education/lib/offering-schedule";
import { CoinBadge } from "~/components/alumni-game/CoinBadge";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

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
    <div className="flex items-center gap-3 rounded-os-card bg-os-card px-4 py-3 border border-os-container">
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

function WithdrawButton({ approved }: { approved: boolean }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const { confirm } = useDialog();
  const pending = fetcher.state !== "idle";
  const error = fetcher.state === "idle" ? fetcher.data?.error : undefined;
  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-full justify-center"
        disabled={pending}
        onClick={async () => {
          const ok = await confirm({
            title: "Withdraw from this offering?",
            description: approved
              ? "You give up your seat in this course."
              : "This removes your sign-up. You can sign up again while sign-ups are open.",
            confirmLabel: "Withdraw",
            tone: "destructive",
          });
          if (ok) fetcher.submit({ intent: "withdraw" }, { method: "post" });
        }}
      >
        {pending ? "Withdrawing…" : "Withdraw"}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-os-red">
          {error}
        </p>
      )}
    </div>
  );
}

export function OfferingSignUpPage({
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
}: {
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
}) {
  const tz = useUserTimeZone();
  const chrome = useOsChrome();
  const now = loadedAt ? new Date(loadedAt) : new Date();
  const sessions = offering.sessions;
  const n = sessions.length;
  const multiSession = n > 1;
  const schedule = scheduleSummary(sessions, tz);
  const location = sessions.find((s) => s.location)?.location ?? null;
  const closes = new Date(offering.registrationClosesAt);
  const closesLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: tz,
  }).format(closes);
  const signedUp = myStatus === "Submitted" || myStatus === "Approved" || myStatus === "Waitlisted";
  const reviewed = offering.requiresReview === true;
  const verb = reviewed ? "apply" : "sign up";
  const signUpLabel = reviewed ? "Apply" : multiSession ? `Sign up for all ${n} sessions` : "Sign up";
  const hubHref = `${base}/${offering.id}/hub`;

  const deadline = signUpsOpen && (
    <div className="flex flex-wrap items-center justify-between gap-3 bg-[color:var(--os-accent-ink)] px-5 py-2.5 text-sm font-semibold text-background">
      <span className="flex items-center gap-2">
        <Clock className="h-4 w-4" aria-hidden />
        {deadlineLabel(closes.getTime() - now.getTime(), verb)}
      </span>
      <span>Closes {closesLabel}</span>
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      <div>
        <BackLink to={base === "/education" ? "/education/offerings" : "/portal/education?tab=browse"}>
          All offerings
        </BackLink>
      </div>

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
              <ol className="divide-y divide-border rounded-os-card bg-os-card px-4 border border-os-container">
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

        <aside className="flex flex-col gap-3 rounded-os-card bg-os-card p-4 lg:sticky lg:top-6 border border-os-container">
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
            <ApplicationStatusNotice
              status={myStatus}
              waitlistRank={myWaitlistRank}
              canApply={canApply}
              courseHref={hubHref}
            />
            {canApply && myStatus !== "Approved" && myStatus !== "Waitlisted" ? (
              <div className="flex items-center gap-2">
                <Link
                  to={`${base}/${offering.id}/apply`}
                  className={buttonClasses(isManager || myStatus === "Submitted" ? "secondary" : "primary", "sm", "w-full justify-center")}
                >
                  <CalendarDays className="h-4 w-4" aria-hidden />
                  {myStatus === "Submitted" ? (reviewed ? "Edit application" : "Edit sign-up") : signUpLabel}
                </Link>
                {isManager ? null : <CoinBadge reason="workshop" />}
              </div>
            ) : (
              !signedUp &&
              !isManager &&
              myStatus !== "Rejected" && (
                <span
                  className={cn(buttonClasses("secondary", "sm", "w-full justify-center"), "pointer-events-none opacity-60")}
                  aria-disabled
                >
                  {opensAt ? `Opens ${formatDateShort(opensAt, tz)}` : "Sign-ups closed"}
                </span>
              )
            )}
            {signedUp && myStatus === "Approved" && enrolledDropLocked(firstSessionStart(sessions), now) ? (
              <p className="text-center text-sm text-muted-foreground">{DROP_AFTER_START_MESSAGE}</p>
            ) : (
              signedUp && <WithdrawButton approved={myStatus === "Approved"} />
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
