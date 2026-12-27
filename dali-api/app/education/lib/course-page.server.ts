import { redirect } from "react-router";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { getMyApplication } from "~/education/lib/apply.server";
import { courseHeaderData, offeringPageData } from "~/education/lib/offering-page.server";
import { getOfferingDetail } from "~/education/lib/offerings.server";
import { hubAction, loadHub, withdrawOfferingAction } from "~/education/lib/offering-surface.server";
import { loadManageOffering } from "~/education/lib/manage-offering.server";
import { runManageOfferingAction } from "~/education/lib/manage-offering-actions.server";
import { sendsAway, type OfferingSurface } from "./offering-surface";
import { asksForManage, courseSearch, holdsAPlace, manageCoursePath } from "./studio-model";

type CourseArgs = { request: Request; params: { offeringId?: string } };

/**
 * One address for a course. People who run it get the course with every tab,
 * enrolled students get the first four, everyone else gets the sign-up page.
 * `?as=student` and `?as=applicant` let a manager look at the other two. A manager
 * with their own sign-up gets their own page first, and `?as=manage` for the rest.
 */
export async function loadCoursePage({ request, params }: CourseArgs, surface: OfferingSurface) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const offeringId = params.offeringId!;
  const url = new URL(request.url);
  const labMember = await isLabMemberSession(auth, request);
  const isManager = surface.kind === "member" && (await isOfferingManager(auth.user.sub, offeringId));
  if (!isManager && sendsAway(surface, labMember)) {
    return redirect(`${surface.otherBase}/${offeringId}${url.search}`);
  }

  const application = await getMyApplication(auth.user.sub, offeringId);
  const ownPlace = isManager && holdsAPlace(application?.status);
  const as = isManager && !ownPlace ? url.searchParams.get("as") : null;
  if (isManager && (ownPlace ? asksForManage(url.searchParams) : as !== "student" && as !== "applicant")) {
    if (ownPlace && url.searchParams.get("as") !== "manage") return redirect(managePath(offeringId, url.search));
    const manage = await loadManageOffering(request, offeringId);
    if (manage instanceof Response) return manage;
    recordRouteVisit(auth.user.sub, `${surface.base}/${offeringId}`, manage.offering.title, request);
    return { view: "manage" as const, course: courseHeaderData(manage.offering), manage, ownPlace };
  }

  const offering = await getOfferingDetail(offeringId);
  if (!offering) throw new Response("Not found", { status: 404 });
  if (offering.status === "Draft" && !isManager && !application) throw new Response("Not found", { status: 404 });

  const course = { ...courseHeaderData(offering), photos: offering.photos };
  if (as === "student" || (as !== "applicant" && application?.status === "Approved")) {
    const { hub, collabToken } = await loadHub({ request, params }, surface);
    return { view: "student" as const, course, hub, collabToken, preview: as === "student", ownPlace };
  }

  if (surface.kind === "member") recordRouteVisit(auth.user.sub, `${surface.base}/${offeringId}`, offering.title, request);
  return {
    view: "sign-up" as const,
    course,
    preview: as === "applicant",
    ownPlace,
    signUp: await offeringPageData(offering, application?.status ?? null, isManager, application?.waitlistRank ?? null),
  };
}

export type CoursePageData = Exclude<Awaited<ReturnType<typeof loadCoursePage>>, Response>;

export async function runCourseAction(args: CourseArgs, surface: OfferingSurface) {
  const auth = await requireAuth(args.request);
  if (!auth.ok) return auth.response;
  const intent = (await args.request.clone().formData()).get("intent");
  if (intent === "withdraw") return withdrawOfferingAction(args);
  if (surface.kind === "member" && (await isOfferingManager(auth.user.sub, args.params.offeringId!))) {
    return runManageOfferingAction(args.request, args.params.offeringId!);
  }
  return hubAction(args, surface);
}

function managePath(offeringId: string, search: string) {
  const params = new URLSearchParams(search);
  params.delete("as");
  return manageCoursePath(offeringId, params.size > 0 ? `?${params}` : "");
}

/** The hub and manage pages are now the course page. Their links keep working, tab and all. */
export function redirectToCourse({ request, params }: CourseArgs, surface: OfferingSurface) {
  return redirect(`${surface.base}/${params.offeringId}${courseSearch(new URL(request.url).search)}`, 301);
}
