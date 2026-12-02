import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/core.hub";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { OsPageHeader } from "~/components/os-section";
import { getOpenCycles } from "~/hiring/lib/cycles";
import { isCoreCycleEligible } from "~/hiring/lib/core-hiring.server";
import { loadCoreTaskboard } from "~/core/lib/taskboard.server";
import { loadProgressBoardData } from "~/projects/lib/progress-board.server";
import { ProgressTab } from "~/projects/progress/ProgressTab";
import { CoreTaskBoard } from "~/core/components/taskboard/CoreTaskBoard";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub, request))) {
    // Non-Core members don't get the Core area. If a Lab members (Core) cycle
    // is open and they're eligible to apply, send them to the application (the
    // invite email links here at /core) instead of bouncing them home. The
    // portal offers a choice when several are open.
    const openCore = await getOpenCycles({ applicants: "LabMembers" });
    if (openCore.length > 0 && (await isCoreCycleEligible(auth.user.sub))) {
      return redirect("/core/apply");
    }
    return redirect("/");
  }

  const board = await loadCoreTaskboard(auth.user.sub, request);
  const currentUserName =
    [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") || auth.user.email;
  const progress = await loadProgressBoardData({
    projectId: board.projectId,
    userId: auth.user.sub,
    request,
    canEditSettings: true,
    memberDirectory: board.options.members,
  });
  return { ...board, progress, currentUserId: auth.user.sub, currentUserName };
}

// Filters and the open task live in the query string; none of them need the board refetched.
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
  if (!formMethod && currentUrl.pathname === nextUrl.pathname && currentUrl.search !== nextUrl.search) {
    return false;
  }
  return defaultShouldRevalidate;
}

export default function CoreTaskboardPage() {
  const { projectId, tasks, options, progress, currentUserId, currentUserName } = useLoaderData<typeof loader>();
  const productTracking = useFeatureFlag("product-tracking");
  return (
    <div className="flex flex-col gap-6">
      <OsPageHeader title="Taskboard" />
      {productTracking && progress ? (
        <ProgressTab
          data={progress}
          tasks={tasks}
          options={options}
          canEdit
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          timeline={null}
        />
      ) : (
      <CoreTaskBoard
        projectId={projectId}
        initialTasks={tasks}
        options={options}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
      />
      )}
    </div>
  );
}
