import { formatDateShort } from "~/lib/display";
import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData, Link } from "react-router";
import { applicantPortalPath } from "~/hiring/lib/applicant-groups";
import { Pill } from "~/components/ui/Pill";
import { applicantStatus, isPast } from "~/hiring/lib/applicant-status";
import { SectionHeading } from "~/components/SectionHeading";
import { ChevronRight } from "lucide-react";
import type { Route } from "./+types/portal.applications";
import { prisma } from "~/lib/db.server";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import {
  inferDomainApplicationStatus,
  domainApplicationStatusInclude,
} from "~/hiring/lib/domain-application-status";
import { domainCloseDate, isDomainClosed } from "~/hiring/lib/domain-windows";
import { derivedCycleStatus } from "~/hiring/lib/cycles";
import { listMyApplications } from "~/education/lib/offerings.server";
import { MyStatusChip } from "~/education/components/OfferingCard";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { buttonClasses } from "~/components/ui/Button";

export const meta: Route.MetaFunction = () => [{ title: "My applications · DALI OS" }];

// Compact hiring summary, one per application across every cycle the student
// applied to (newest first): the cycle name, the applicant's overall status,
// and a per-domain status line. The full tracker (interview booking, decision
// views) stays at /portal/hiring — this is the at-a-glance entry to it, so the
// combined page can list both application kinds without duplicating that
// whole surface.
async function loadHiringSummaries(userId: string) {
  const applications = await prisma.application.findMany({
    where: { userId, applicationCycle: { applicants: "Students" } },
    include: {
      statusUpdates: true,
      applicationCycle: {
        include: {
          statusUpdates: { orderBy: { createdAt: "desc" }, take: 1 },
          domains: { where: { isReady: true }, select: { closeDate: true } },
        },
      },
      domainApplications: {
        where: { selected: true },
        include: { ...domainApplicationStatusInclude, domain: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // Per-domain close windows (DomainApplicationCycle.closeDate), keyed by
  // cycle+domain — not on DomainApplication itself, so a separate batch read.
  const cycleIds = [...new Set(applications.map((a) => a.applicationCycleId))];
  const domainWindows = cycleIds.length
    ? await prisma.domainApplicationCycle.findMany({
        where: { applicationCycleId: { in: cycleIds } },
        select: { applicationCycleId: true, domainId: true, closeDate: true },
      })
    : [];
  const closeDateByKey = new Map(
    domainWindows.map((d) => [`${d.applicationCycleId}:${d.domainId}`, d.closeDate]),
  );

  return applications.map((application) => {
    const cycle = application.applicationCycle;
    const cycleStatus = derivedCycleStatus(cycle);

    // Withdrawn (which always follows Submitted) wins over the earlier entries.
    const latest = application.statusUpdates
      .slice()
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.newStatus;
    const applicationStatus =
      latest === "Withdrawn" || latest === "Draft"
        ? latest
        : application.statusUpdates.some((u) => u.newStatus === "Submitted")
          ? "Submitted"
          : "Draft";

    const domains = application.domainApplications.map((da) => {
      const window = { closeDate: closeDateByKey.get(`${cycle.id}:${da.domainId}`) ?? null };
      return {
        id: da.id,
        domainName: da.domain?.name ?? "Unknown",
        status: inferDomainApplicationStatus(
          { ...da, application: { statusUpdates: application.statusUpdates } } as any,
          cycleStatus,
        ),
        open: cycleStatus === "Open" && !isDomainClosed(window, cycle),
        closeDate: domainCloseDate(window, cycle)?.toISOString() ?? null,
      };
    });

    return {
      id: application.id,
      // An unsubmitted draft in an open cycle opens the form itself.
      href:
        applicationStatus === "Draft" && cycleStatus === "Open"
          ? applicantPortalPath("Students", cycle.id)
          : `/portal/hiring?cycle=${cycle.id}`,
      cycleName: cycle.name,
      note: applicationNote({
        applicationStatus,
        submittedAt:
          application.statusUpdates
            .filter((u) => u.newStatus === "Submitted")
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.createdAt.toISOString() ?? null,
        domains,
        closeDate: cycle.closeDate?.toISOString() ?? null,
        cycleOpen: cycleStatus === "Open",
      }),
      domains,
    };
  });
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  // Lab members use the member surfaces (education hub + /hiring), not the portal.
  if (await isLabMemberSession(auth, request)) return redirect("/education");

  const [educationApps, hiring] = await Promise.all([
    listMyApplications(auth.user.sub),
    loadHiringSummaries(auth.user.sub),
  ]);
  return { educationApps, hiring };
}

type NoteInput = {
  applicationStatus: string;
  submittedAt: string | null;
  domains: { status: string; open: boolean; closeDate: string | null }[];
  closeDate: string | null;
  cycleOpen?: boolean;
};

/** The line under a cycle: when it was sent, or when what is left closes. */
export function applicationNote({ applicationStatus, submittedAt, domains, closeDate, cycleOpen = true }: NoteInput): string {
  if (applicationStatus === "Withdrawn") return "Withdrawn";
  const left = domains.filter((d) => d.status === "ApplicationOpen");
  const open = left.filter((d) => d.open);
  const dates = (open.length > 0 ? open : left).map((d) => d.closeDate).filter((d): d is string => !!d).sort();
  const date = dates[0] ?? (domains.length === 0 ? closeDate : null);
  const past = !!date && isPast(date);
  const takesChanges = open.length > 0 || (domains.length === 0 && cycleOpen);
  const window = !date
    ? null
    : past
      ? `Closed ${formatDateShort(date)}`
      : takesChanges
        ? `Closes ${formatDateShort(date)}`
        : "Closed";
  if (applicationStatus === "Submitted" && submittedAt) {
    const sent = `Submitted ${formatDateShort(submittedAt)}`;
    return open.length > 0 && window ? `${sent}. ${window}` : sent;
  }
  return window ? `Not submitted. ${window}` : "Not submitted";
}

// Both sections share one row: the title link stretches over the whole row, so
// the row is the button. Anything else clickable in it sits above with z-10.
const LIST = "overflow-hidden rounded-os-card bg-card divide-y divide-border border border-border";
const ROW =
  "relative flex items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-os-card-hover max-sm:flex-col max-sm:items-start max-sm:gap-2";
const ROW_LINK =
  "block text-sm font-semibold text-foreground after:absolute after:inset-0";

export default function PortalApplications() {
  const { educationApps, hiring } = useLoaderData<typeof loader>();
  const isEmpty = hiring.length === 0 && educationApps.length === 0;

  return (
    <div className="px-4 py-10 sm:px-6">
      <div className="flex max-w-reading flex-col gap-8">
      <PageTitle hidden>My applications</PageTitle>

      {isEmpty ? (
        <EmptyState
          art="application-stack"
          title="You haven't applied to anything yet"
          className="rounded-os-card bg-card py-12 border border-border"
          actions={
            <>
              <Link to="/portal/hiring" className={buttonClasses("primary")}>
                Apply to DALI
              </Link>
              <Link to="/portal/education?tab=browse" className={buttonClasses("secondary")}>
                Browse courses
              </Link>
            </>
          }
        >
          Apply to join the lab or register for a workshop or miniseries. Your applications show up here.
        </EmptyState>
      ) : (
        <>
          {hiring.length > 0 && (
            <section>
              <SectionHeading title="DALI Lab" className="mb-2" />
              <ul className={LIST}>
                {hiring.map((app) => (
                  <li key={app.id} className={ROW}>
                    <div className="min-w-0 sm:flex-1">
                      <Link to={app.href} className={ROW_LINK}>
                        {app.cycleName}
                      </Link>
                      <p className="text-sm text-muted-foreground">{app.note}</p>
                    </div>
                    <ul className="flex flex-wrap justify-end gap-x-4 gap-y-2 max-sm:w-full max-sm:flex-col">
                      {app.domains.map((d) => {
                        const status = applicantStatus(d.status, d.open);
                        return (
                          <li key={d.id} className="flex items-center gap-2 text-sm text-foreground max-sm:justify-between">
                            {d.domainName}
                            <Pill dot={status.dot}>{status.label}</Pill>
                          </li>
                        );
                      })}
                    </ul>
                    <ChevronRight className="size-icon shrink-0 text-muted-foreground max-sm:hidden" aria-hidden />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {educationApps.length > 0 && (
            <section>
              <SectionHeading title="Education" className="mb-2" />
              <ul className={LIST}>
                {educationApps.map((a) => (
                  <li key={a.id} className={ROW}>
                    <div className="min-w-0">
                      <Link to={`/portal/education/${a.offeringId}`} className={ROW_LINK}>
                        {a.offeringTitle}
                      </Link>
                      <p className="text-sm text-muted-foreground">Applied {formatDateShort(a.submittedAt)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-sm text-foreground max-sm:w-full max-sm:justify-between sm:ml-auto">
                      {a.offeringType}
                      {a.certificateId && (
                        <Link
                          to={`/education/certificates/${a.certificateId}`}
                          className="relative z-10 font-semibold text-os-accent-ink hover:underline"
                        >
                          Certificate
                        </Link>
                      )}
                      <MyStatusChip status={a.status} />
                    </div>
                    <ChevronRight className="size-icon shrink-0 text-muted-foreground max-sm:hidden" aria-hidden />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      </div>
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
