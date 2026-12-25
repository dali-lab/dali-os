import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData, useSearchParams } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import type { Route } from "./+types/portal.education";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { browseOfferings } from "~/education/lib/offerings-browse.server";
import { getStudentDashboard } from "~/education/lib/lms.server";
import { OfferingsBrowser } from "~/education/components/OfferingsBrowser";
import { StudentDashboard } from "~/education/components/StudentDashboard";
import { BookOpen, Compass } from "lucide-react";
import { PageTabRow } from "~/components/os-page";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { Button } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";

export const meta: Route.MetaFunction = () => [
  { title: "Education · DALI OS" },
];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  // Lab members use the member-shell education surface instead.
  if (await isLabMemberSession(auth, request)) return redirect("/education");

  const [browse, dashboard] = await Promise.all([
    browseOfferings(request, { userId: auth.user.sub, isCore: false }),
    getStudentDashboard(auth.user.sub),
  ]);
  return { browse, dashboard };
}

type EducationTab = "courses" | "browse";
const TABS = [
  { key: "courses", label: "My courses", icon: BookOpen },
  { key: "browse", label: "Browse offerings", icon: Compass },
] as const;

function openTab(dashboard: { myCourses: { isPast: boolean }[] }, params: URLSearchParams): EducationTab {
  const requested = params.get("tab");
  if (requested === "courses" || requested === "browse") return requested;
  return dashboard.myCourses.some((c) => !c.isPast) ? "courses" : "browse";
}

export const handle = {
  breadcrumbTrail: (data: unknown, params: URLSearchParams) => {
    const tab = openTab((data as { dashboard: Parameters<typeof openTab>[0] }).dashboard, params);
    return [LISTS.portalEducation, { label: TABS.find((t) => t.key === tab)!.label }];
  },
};

export default function PortalEducation() {
  const chrome = useOsChrome();
  const { browse, dashboard } = useLoaderData<typeof loader>();
  const tz = useUserTimeZone();
  const hasCourses = dashboard.myCourses.some((c) => !c.isPast);
  // My courses and the catalog are separate tabs. With nothing enrolled there
  // is nothing to show on the first, so the page opens on Browse.
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get("tab");
  const tab: EducationTab =
    requested === "courses" || requested === "browse"
      ? requested
      : hasCourses
        ? "courses"
        : "browse";

  return (
    <div className="px-6 py-10 flex flex-col gap-8">
      <PageTitle hidden>
          Education at DALI
        </PageTitle>

      <PageTabRow
        label="Education sections"
        tabs={TABS.map((t) => ({
          label: t.label,
          icon: t.icon,
          active: tab === t.key,
          onClick: () => setSearchParams({ tab: t.key }, { replace: true }),
        }))}
      />

      {tab === "courses" &&
        (hasCourses || dashboard.openCheckIns.length > 0 || dashboard.dueSoon.length > 0 ? (
          <StudentDashboard
            dashboard={dashboard}
            tz={tz}
            paths={{
              course: (id) => `/portal/education/${id}/hub`,
              checkIn: (sessionId) => `/education/check-in/${sessionId}`,
              assignment: (offeringId, assignmentId) =>
                `/portal/education/${offeringId}/assignments/${assignmentId}`,
            }}
          />
        ) : (
          <div className="bg-card rounded-os-card border border-border">
            <EmptyState
              art="grad-cap"
              title="You're not in a course yet"
              actions={
                <Button variant="primary" onClick={() => setSearchParams({ tab: "browse" }, { replace: true })}>
                  Browse offerings
                </Button>
              }
            >
              Courses you sign up for show up here.
            </EmptyState>
          </div>
        ))}

      {tab === "browse" && (
        <OfferingsBrowser {...browse} base="/portal/education" title={null} />
      )}
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
