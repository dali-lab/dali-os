import type { ShouldRevalidateFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import type { Route } from "./+types/education.$offeringId";
import { LISTS } from "~/lib/page-trails";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { CoursePage } from "~/education/components/course/CoursePage";
import { loadCoursePage, runCourseAction } from "~/education/lib/course-page.server";
import { MEMBER_SURFACE, surfaceTitle } from "~/education/lib/offering-surface";
import { asksForManage, COURSE_TAB_LABELS, manageCoursePath, resolveCourseTab } from "~/education/lib/studio-model";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: surfaceTitle(MEMBER_SURFACE, data?.course.title ?? "Course") },
];

export const handle = {
  breadcrumbTrail: (data: unknown, params: URLSearchParams) => {
    const { view, course, ownPlace } = data as { view?: string; ownPlace?: boolean; course?: { id: string; title: string } };
    if (!course) return null;
    if (view !== "manage") return [LISTS.offerings, { label: course.title }];
    const tab = resolveCourseTab(params.get("tab"));
    return [
      LISTS.teaching,
      { label: course.title, to: ownPlace ? manageCoursePath(course.id) : `/education/${course.id}` },
      ...(tab === "overview" ? [] : [{ label: COURSE_TAB_LABELS[tab] }]),
    ];
  },
};

const LOADER_SEARCH_PARAMS = ["session", "as"] as const;

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  if (asksForManage(args.currentUrl.searchParams) !== asksForManage(args.nextUrl.searchParams)) return args.defaultShouldRevalidate;
  return skipClientOnlySearchChange(args, LOADER_SEARCH_PARAMS);
}

export const loader = (args: Route.LoaderArgs) => loadCoursePage(args, MEMBER_SURFACE);

export const action = (args: Route.ActionArgs) => runCourseAction(args, MEMBER_SURFACE);

export default function MemberCourse() {
  const data = useLoaderData<typeof loader>();
  return <CoursePage key={data.course.id} surface={MEMBER_SURFACE} data={data} />;
}
