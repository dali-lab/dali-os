import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/education.taskboard";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { APPLICATION_TZ, ymdFromDate } from "~/lib/timezone";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { redirectDartmouthToPortal } from "~/education/lib/access.server";
import { loadBoard } from "~/education/lib/taskboard/taskboard.server";
import { handleTaskboardAction, resultId } from "~/education/lib/taskboard/actions.server";
import { resolveViewed } from "~/education/lib/taskboard/view";
import { currentPosition } from "~/education/lib/taskboard/weeks";
import { TaskboardPage } from "~/education/components/taskboard/TaskboardPage";
import { EducationBoardHeader } from "~/education/components/taskboard/EducationBoardHeader";
import { loadEducationProgress } from "~/education/lib/taskboard/progress.server";
import { isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import { isProductTrackingOn } from "~/projects/lib/task-sprint.server";
import { ProgressTab } from "~/projects/progress/ProgressTab";

export const meta: Route.MetaFunction = () => [{ title: "Taskboard · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = redirectDartmouthToPortal(auth);
  if (portalRedirect) return portalRedirect;
  const roles = await getUserRoles(auth.user.sub, request);
  const productTracking = await isProductTrackingOn(auth.user.sub, request);
  const allowed = roles.isCore || (productTracking && (await isCurrentTermInstructor(auth.user.sub, request)));
  if (!allowed) return redirect("/education");
  if (!(await isFeatureEnabled("education-taskboard", auth.user.sub, roles, request))) {
    return redirect("/education");
  }

  if (productTracking) {
    const currentUserName = [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") || auth.user.email;
    const page = await loadEducationProgress({ userId: auth.user.sub, request, currentUserName });
    if (page) return { mode: "progress" as const, ...page, currentUserId: auth.user.sub, currentUserName };
  }

  const now = new Date();
  const board = await loadBoard(now);
  const today = ymdFromDate(now, APPLICATION_TZ);
  const current = currentPosition(board.periods, today);
  const params = new URL(request.url).searchParams;
  const viewed = resolveViewed(board.periods, current, params.get("period"), params.get("week"));
  return { mode: "legacy" as const, ...board, today, current, viewed, userId: auth.user.sub };
}

export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: {
  currentUrl: URL;
  nextUrl: URL;
  formMethod?: string;
  defaultShouldRevalidate: boolean;
}) {
  const filterOnly =
    !formMethod &&
    currentUrl.pathname === nextUrl.pathname &&
    currentUrl.search !== nextUrl.search &&
    new URLSearchParams(currentUrl.search).get("week") === new URLSearchParams(nextUrl.search).get("week") &&
    new URLSearchParams(currentUrl.search).get("period") === new URLSearchParams(nextUrl.search).get("period");
  return filterOnly ? false : defaultShouldRevalidate;
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore || !(await isFeatureEnabled("education-taskboard", auth.user.sub, roles, request))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const result = await handleTaskboardAction(await request.formData(), auth.user.sub, new Date());
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return { ok: true, id: resultId(result) };
}

export default function EducationTaskboard() {
  const data = useLoaderData<typeof loader>();
  if (data.mode === "progress") {
    return (
      <div className="flex flex-col gap-6">
        <EducationBoardHeader termCode={data.header.termCode} instructors={data.header.instructors} />
        <ProgressTab
          data={data.progress}
          tasks={data.tasks}
          options={data.options}
          canEdit
          currentUserId={data.currentUserId}
          currentUserName={data.currentUserName}
          timeline={data.timeline}
        />
      </div>
    );
  }
  const { mode: _mode, ...board } = data;
  return <TaskboardPage {...board} />;
}
