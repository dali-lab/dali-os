import { PageTitle } from "~/components/PageTitle";
import { useLoaderData, Link } from "react-router";
import { ChevronRight, CircleAlert, CircleCheck } from "lucide-react";
import type { Route } from "./+types/education";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { redirectNonMemberToPortalEducation } from "~/education/lib/access.server";
import { listMyApplications } from "~/education/lib/offerings.server";
import { getStudentDashboard } from "~/education/lib/lms.server";
import { myCreditStanding } from "~/education/lib/ce-credits.server";
import { ceStandingLine } from "~/education/lib/ce-status";
import { StudentDashboard } from "~/education/components/StudentDashboard";
import { SectionHeading } from "~/components/SectionHeading";
import { buttonClasses } from "~/components/ui/Button";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { cn } from "~/lib/cn";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Pill } from "~/components/ui/Pill";
import { applicationNotice } from "~/education/components/ApplicationStatusNotice";

export const meta: Route.MetaFunction = () => [{ title: "Education · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectNonMemberToPortalEducation(auth, request);
  if (portalRedirect) return portalRedirect;

  const [myApplications, ceStanding, dashboard] = await Promise.all([
    listMyApplications(auth.user.sub),
    myCreditStanding(auth.user.sub),
    getStudentDashboard(auth.user.sub),
  ]);
  return { myApplications, ceStanding, dashboard };
}

export function StatusPill({ status }: { status: string }) {
  const notice = applicationNotice(status);
  return (
    <Pill dot={notice?.dot ?? "unset"}>
      {notice?.label ?? status}
    </Pill>
  );
}

export default function EducationHub() {
  const { myApplications, ceStanding, dashboard } = useLoaderData<typeof loader>();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <PageTitle hidden>Education</PageTitle>

        {ceStanding && (
          <Link
            to="/education/ce-credit"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-os-card border border-border bg-card px-5 py-3 hover:bg-os-card-hover"
          >
            {ceStanding.compliant ? (
              <CircleCheck className="size-icon shrink-0 text-os-green" />
            ) : (
              <CircleAlert className="size-icon shrink-0 text-os-amber" />
            )}
            <span className="text-sm font-semibold text-foreground">CE credit</span>
            <span className="text-sm text-muted-foreground">
              {ceStandingLine(ceStanding.state, ceStanding.termCode)}
            </span>
            <ChevronRight className="ml-auto size-icon shrink-0 text-muted-foreground" />
          </Link>
        )}
      </div>

      <StudentDashboard
        dashboard={dashboard}
        paths={{
          course: (id) => `/education/${id}`,
          checkIn: (sessionId) => `/education/check-in/${sessionId}`,
          assignment: (offeringId, assignmentId) =>
            `/education/${offeringId}/assignments/${assignmentId}`,
        }}
      />

      {dashboard.myCourses.length === 0 && myApplications.length === 0 && (
        <div className="rounded-os-card bg-card border border-border">
          <EmptyState
            art="grad-cap"
            title="You're not in a course yet"
            actions={
              <Link to="/education/offerings" className={buttonClasses("primary")}>
                Browse offerings
              </Link>
            }
          >
            Courses you sign up for show up here.
          </EmptyState>
        </div>
      )}

      {myApplications.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeading title="Your applications" />
          <ul className={ROWS_CLASS}>
            {myApplications.map((a) => (
              <li key={a.id} className={cn(ROW_CLASS, "flex items-center justify-between gap-3 px-5 py-3")}>
                <div className="min-w-0">
                  <Link
                    to={`/education/${a.offeringId}`}
                    className="truncate text-sm font-medium text-foreground hover:underline"
                  >
                    {a.offeringTitle}
                  </Link>
                  <p className="text-xs text-muted-foreground">{a.offeringType}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {a.certificateId && (
                    <Link
                      to={`/education/certificates/${a.certificateId}`}
                      className="text-xs font-semibold text-os-accent-ink hover:underline"
                    >
                      Certificate
                    </Link>
                  )}
                  <StatusPill status={a.status} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
