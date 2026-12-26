import { formatDateRange, formatDeadline } from "~/lib/display";
import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData, Link } from "react-router";
import type { Route } from "./+types/portal";
import { prisma } from "~/lib/db.server";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { memberLandingFor } from "~/lib/member-landing.server";
import { upcomingPublicHiringEvents } from "~/hiring/lib/public-hiring-events.server";
import { redirectToLogin } from "~/lib/login-next";
import { getActiveCycles } from "~/hiring/lib/cycles";
import { applicantPortalPath } from "~/hiring/lib/applicant-groups";
import { cycleDeadlineSummary, domainCloseDate, isDomainClosed } from "~/hiring/lib/domain-windows";
import { domainApplicationStatusInclude, inferDomainApplicationStatus } from "~/hiring/lib/domain-application-status";
import { listCatalog, registrationOpen, type CatalogOffering } from "~/education/lib/offerings.server";
import { manageCoursePath } from "~/education/lib/studio-model";
import { CalendarClock, Check, ChevronRight, NotebookPen, ScrollText } from "lucide-react";
import { cn } from "~/lib/cn";
import { SectionHeading } from "~/components/SectionHeading";
import { Pill, StatusTag } from "~/components/ui/Pill";
import { MyStatusChip } from "~/education/components/OfferingCard";
import { applicationRows, waitingOnYou, type HomeCourse, type HomeCycle, type WaitingItem } from "~/hiring/lib/portal-home";
import { buttonClasses } from "~/components/ui/Button";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export const meta: Route.MetaFunction = () => [{ title: "Home · DALI OS" }];

const MAX_OFFERINGS = 6;

function offeringLine(o: CatalogOffering): string {
  const when = !o.startsAt
    ? "Dates to come"
    : o.sessionCount > 1 && o.endsAt
      ? `${o.sessionCount} sessions, ${formatDateRange(o.startsAt, o.endsAt)}`
      : formatDeadline(o.startsAt);
  return [o.type, when, ...o.locations.slice(0, 1)].join(". ");
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (await isLabMemberSession(auth, request)) {
    return redirect((await memberLandingFor(auth.user.sub, null, request)) ?? "/");
  }

  const [cycles, offerings, instructorAssignments, hiringApplicationCount, educationApplicationCount] =
    await Promise.all([
      getActiveCycles({ applicants: "Students" }),
      listCatalog(auth.user.sub),
      // A non-member can hold instructor assignments (external instructor) — the
      // Teaching card is their door into the management surface.
      prisma.instructorAssignment.findMany({
        where: { userId: auth.user.sub },
        select: { offering: { select: { id: true, title: true } } },
      }),
      prisma.application.count({ where: { userId: auth.user.sub } }),
      prisma.educationApplication.count({ where: { applicantUserId: auth.user.sub } }),
    ]);
  const teachingOfferings = Array.from(
    new Map(
      instructorAssignments.map((a) => [a.offering.id, a.offering]),
    ).values(),
  );
  // The latest status on my application in each active cycle
  // (Draft → Submitted → Withdrawn). Several cycles can be active at once.
  const [myActiveApps, readyDomainRows, hiringEvents] = await Promise.all([
    prisma.application.findMany({
      where: { userId: auth.user.sub, applicationCycleId: { in: cycles.map((c) => c.id) } },
      select: {
        applicationCycleId: true,
        statusUpdates: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { newStatus: true },
        },
        domainApplications: {
          where: { selected: true },
          include: { ...domainApplicationStatusInclude, domain: { select: { name: true } } },
        },
      },
    }),
    prisma.domainApplicationCycle.findMany({
      where: { applicationCycleId: { in: cycles.map((c) => c.id) }, isReady: true },
      select: { applicationCycleId: true, domainId: true, closeDate: true },
    }),
    upcomingPublicHiringEvents(cycles.map((c) => c.id)),
  ]);
  const statusByCycle = new Map(
    myActiveApps.map((a) => [a.applicationCycleId, a.statusUpdates[0]?.newStatus ?? null]),
  );
  const selectedDomainIdsByCycle = new Map(
    myActiveApps.map((a) => [a.applicationCycleId, a.domainApplications.map((da) => da.domainId)]),
  );
  const readyDomainsByCycle = new Map<string, { domainId: string; closeDate: Date | null }[]>();
  for (const d of readyDomainRows) {
    const arr = readyDomainsByCycle.get(d.applicationCycleId) ?? [];
    arr.push({ domainId: d.domainId, closeDate: d.closeDate });
    readyDomainsByCycle.set(d.applicationCycleId, arr);
  }
  const windowOf = (cycle: (typeof cycles)[number], domainId: string) =>
    readyDomainsByCycle.get(cycle.id)?.find((d) => d.domainId === domainId) ?? { closeDate: null };
  const domainsOf = (cycle: (typeof cycles)[number]) =>
    (myActiveApps.find((a) => a.applicationCycleId === cycle.id)?.domainApplications ?? []).map((da) => {
      const window = windowOf(cycle, da.domainId);
      return {
        id: da.id,
        name: da.domain.name,
        status: inferDomainApplicationStatus(da, cycle.currentStatus),
        open: cycle.currentStatus === "Open" && !isDomainClosed(window, cycle),
        closeDate: domainCloseDate(window, cycle)?.toISOString() ?? null,
        sent: !!da.submittedAt && !da.closureReason,
      };
    });

  // Current courses only: finished or closed-out ones are history, not home.
  const now = new Date();
  const enrolled = offerings.filter(
    (o) => o.myStatus === "Approved" && o.closedOutAt == null && (o.endsAt == null || o.endsAt >= now),
  );
  const pending = offerings.filter((o) => o.myStatus === "Submitted" || o.myStatus === "Waitlisted");
  const openToMe = offerings.filter((o) => registrationOpen(o) && !enrolled.includes(o) && !pending.includes(o));
  return {
    firstName: auth.user.firstName ?? null,
    hiringEvents,
    hasApplications: hiringApplicationCount + educationApplicationCount > 0,
    cycles: cycles.map((c): HomeCycle => {
      const { closeDate, earlierDomainsExist } = cycleDeadlineSummary(
        readyDomainsByCycle.get(c.id) ?? [],
        c,
        selectedDomainIdsByCycle.get(c.id),
      );
      return {
        id: c.id,
        name: c.name,
        open: c.currentStatus === "Open",
        closeDate: closeDate?.toISOString() ?? null,
        someCloseEarlier: earlierDomainsExist,
        applicationStatus: statusByCycle.get(c.id) ?? null,
        domains: domainsOf(c),
        applyHref: applicantPortalPath("Students", c.id),
        trackHref: `/portal/hiring?cycle=${c.id}`,
      };
    }),
    courses: enrolled.map((o): HomeCourse => ({ id: o.id, title: o.title, openAssignments: o.openAssignments })),
    offerings: [...enrolled, ...pending, ...openToMe].slice(0, MAX_OFFERINGS).map((o) => ({
      id: o.id,
      title: o.title,
      detail: offeringLine(o),
      myStatus: enrolled.includes(o) || pending.includes(o) ? o.myStatus : null,
    })),
    teaching: {
      offerings: teachingOfferings,
    },
  };
}

type PortalData = Exclude<Awaited<ReturnType<typeof loader>>, Response>;

const LIST = "divide-y divide-border overflow-hidden rounded-os-card border border-border bg-card";
const ROW = "relative flex items-center justify-between gap-4 px-5 py-3";
const ROW_LINK = "text-sm font-semibold text-foreground after:absolute after:inset-0";

const WAITING_ICON = { interview: CalendarClock, application: ScrollText, assignments: NotebookPen } as const;

function WaitingOnYou({ items, emails }: { items: WaitingItem[]; emails: boolean }) {
  return (
    <section>
      <SectionHeading title="Waiting on you" className="mb-2" />
      {items.length === 0 ? (
        <p className="flex items-center gap-3 rounded-os-card border border-border bg-card px-5 py-3 text-sm text-muted-foreground">
          <Check className="size-icon shrink-0 text-os-green" aria-hidden />
          Nothing is waiting on you.{emails && " We email you when that changes."}
        </p>
      ) : (
        <ul className={LIST}>
          {items.map((item) => {
            const Icon = WAITING_ICON[item.kind];
            return (
              <li key={item.key} className="flex items-center justify-between gap-4 px-5 py-3 max-sm:flex-col max-sm:items-stretch">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-os-item bg-os-well text-os-accent-ink">
                    <Icon className="size-icon" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                    <p className="text-sm text-muted-foreground">{item.detail}</p>
                  </div>
                </div>
                <Link to={item.action.href} className={buttonClasses("primary", "md", "shrink-0 justify-center")}>
                  {item.action.label}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function YourApplications({ cycles, hasApplications }: { cycles: HomeCycle[]; hasApplications: boolean }) {
  const rows = applicationRows(cycles);
  return (
    <section>
      <SectionHeading
        title="Your applications"
        className="mb-2"
        link={hasApplications ? { label: "See all", to: "/portal/applications" } : undefined}
      />
      {rows.length === 0 ? (
        <EmptyState
          art="application-stack"
          title="No application cycle is open"
          className="rounded-os-card border border-border bg-card"
          actions={
            <Link
              to={hasApplications ? "/portal/applications" : "/portal/education?tab=browse"}
              className={buttonClasses("secondary")}
            >
              {hasApplications ? "My applications" : "Browse education"}
            </Link>
          }
        >
          Check back at the start of a term.
        </EmptyState>
      ) : (
        <ul className={LIST}>
          {rows.map((row) => (
            <li key={row.key} className={cn(ROW, row.href && "transition-colors hover:bg-os-card-hover")}>
              <div className="min-w-0">
                {row.href && !row.apply ? (
                  <Link to={row.href} className={ROW_LINK}>
                    {row.title}
                  </Link>
                ) : (
                  <h3 className="text-sm font-semibold text-foreground">{row.title}</h3>
                )}
                <p className="text-sm text-muted-foreground">{row.detail}</p>
              </div>
              {row.status && <Pill dot={row.status.dot}>{row.status.label}</Pill>}
              {row.apply && row.href && (
                <Link to={row.href} className={buttonClasses("primary", "md", "shrink-0")}>
                  Apply
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Education({ offerings }: { offerings: PortalData["offerings"] }) {
  return (
    <section>
      <SectionHeading title="Education" className="mb-2" link={{ label: "All offerings", to: "/portal/education?tab=browse" }} />
      {offerings.length === 0 ? (
        <EmptyState
          art="grad-cap"
          title="Nothing is open for sign-up"
          className="rounded-os-card border border-border bg-card"
        >
          Workshops and miniseries show up here each term.
        </EmptyState>
      ) : (
        <ul className={LIST}>
          {offerings.map((o) => (
            <li key={o.id} className={cn(ROW, "transition-colors hover:bg-os-card-hover")}>
              <div className="min-w-0">
                <Link to={`/portal/education/${o.id}`} className={ROW_LINK}>
                  {o.title}
                </Link>
                <p className="text-sm text-muted-foreground">{o.detail}</p>
              </div>
              {o.myStatus ? (
                <span className="relative shrink-0">
                  <MyStatusChip status={o.myStatus} />
                </span>
              ) : (
                <StatusTag word="Open for sign-up" className="shrink-0" />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const EVENT_KIND_LABEL: Record<string, string> = {
  HelpHour: "Help hour",
  Social: "Social",
  InfoSession: "Info session",
  Other: "Event",
};

function HiringEvents({ events }: { events: PortalData["hiringEvents"] }) {
  return (
    <section>
      <SectionHeading title="Upcoming events" className="mb-2" />
      <ul className={LIST}>
        {events.map((e) => (
          <li key={e.id} className="px-5 py-3">
            <h3 className="text-sm font-semibold text-foreground">{e.title}</h3>
            <p className="text-sm text-muted-foreground">
              {[EVENT_KIND_LABEL[e.kind] ?? "Event", formatDeadline(e.startsAt), e.location].filter(Boolean).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Teaching({ offerings }: { offerings: PortalData["teaching"]["offerings"] }) {
  return (
    <section>
      <SectionHeading
        title="Teaching"
        className="mb-2"
        link={offerings.length > 1 ? { label: "Manage offerings", to: "/education/manage" } : undefined}
      />
      <ul className={LIST}>
        {offerings.map((o) => (
          <li key={o.id} className={cn(ROW, "transition-colors hover:bg-os-card-hover")}>
            <div className="min-w-0">
              <Link to={manageCoursePath(o.id)} className={ROW_LINK}>
                {o.title}
              </Link>
              <p className="text-sm text-muted-foreground">Sessions, applications, attendance and grading</p>
            </div>
            <ChevronRight className="size-icon shrink-0 text-muted-foreground" aria-hidden />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function PortalHome() {
  const { firstName, hasApplications, cycles, courses, offerings, hiringEvents, teaching } = useLoaderData<typeof loader>();

  return (
    <div className="px-4 py-10 sm:px-6">
      <div className="flex max-w-reading flex-col gap-8">
        <PageTitle>{firstName ? `Welcome, ${firstName}` : "Welcome to DALI"}</PageTitle>
        <WaitingOnYou
          items={waitingOnYou(cycles, courses)}
          emails={cycles.some((c) => c.applicationStatus === "Submitted")}
        />
        <YourApplications cycles={cycles} hasApplications={hasApplications} />
        <Education offerings={offerings} />
        {hiringEvents.length > 0 && <HiringEvents events={hiringEvents} />}
        {teaching.offerings.length > 0 && <Teaching offerings={teaching.offerings} />}
      </div>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
