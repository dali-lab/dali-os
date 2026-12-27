import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData, type ShouldRevalidateFunctionArgs } from "react-router";
import type { Route } from "./+types/education.taskboard";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { redirectNonMemberToPortalEducation } from "~/education/lib/access.server";
import { loadEducationProgress } from "~/education/lib/taskboard/progress.server";
import { isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { ProgressTab } from "~/projects/progress/ProgressTab";

export const meta: Route.MetaFunction = () => [{ title: "Taskboard · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectNonMemberToPortalEducation(auth, request);
  if (portalRedirect) return portalRedirect;
  const roles = await getUserRoles(auth.user.sub, request);
  const allowed = roles.isCore || (await isCurrentTermInstructor(auth.user.sub, request));
  if (!allowed) return redirect("/education");

  const currentUserName = [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") || auth.user.email;
  const page = await loadEducationProgress({ userId: auth.user.sub, request, currentUserName });
  if (!page) return redirect("/education");
  return { ...page, currentUserId: auth.user.sub, currentUserName };
}

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, []);
}

export default function EducationTaskboard() {
  const data = useLoaderData<typeof loader>();
  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>Taskboard</PageTitle>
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
