import { useLoaderData } from "react-router";
import type { Route } from "./+types/portal.education.$offeringId";
import { portalCourseTrail } from "~/lib/page-trails";
import { CoursePage } from "~/education/components/course/CoursePage";
import { loadCoursePage, runCourseAction } from "~/education/lib/course-page.server";
import { PORTAL_SURFACE, surfaceTitle } from "~/education/lib/offering-surface";
import { ApplicantErrorBoundary } from "~/components/ApplicantErrorBoundary";

export const handle = {
  breadcrumbTrail: (data: unknown) => portalCourseTrail((data as { course?: { id: string; title: string } }).course),
};

export const meta: Route.MetaFunction = ({ data }) => [
  { title: surfaceTitle(PORTAL_SURFACE, data?.course.title ?? "Course") },
];

export const loader = (args: Route.LoaderArgs) => loadCoursePage(args, PORTAL_SURFACE);

export const action = (args: Route.ActionArgs) => runCourseAction(args, PORTAL_SURFACE);

export default function PortalCourse() {
  const data = useLoaderData<typeof loader>();
  return (
    <div className="w-full px-4 py-8 sm:px-6">
      <CoursePage key={data.course.id} surface={PORTAL_SURFACE} data={data} />
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ApplicantErrorBoundary error={error} />;
}
