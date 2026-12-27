// Core ▸ Drive folders: where Core's auto-filed items (meeting notes,
// agreements, email and education templates) land. Hiring has its own page at
// /hiring/drive-folders.

import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/core.drive-folders";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, isAdmin } from "~/lib/roles";
import { coreHandle } from "~/core/coreNav";
import { CORE_PROCESS_ID } from "~/lib/process-ids";
import { DriveReceivers } from "~/components/drive/DriveReceivers";

export const handle = coreHandle("drive-folders");

export const meta: Route.MetaFunction = () => [{ title: "Drive folders · Core · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");
  return {
    isAdmin: await isAdmin(auth.user.sub),
    processId: CORE_PROCESS_ID,
  };
}

export default function CoreDriveFoldersPage() {
  const { processId } = useLoaderData<typeof loader>();
  return (
    <div className="max-w-reading">
      <PageTitle hidden>Drive folders</PageTitle>
      <p className="text-sm text-muted-foreground">
        Where Core files meeting notes, agreements, and templates. Each slot takes any folder inside
        Core, and you can also mark a folder from its Folder settings in Drive. Hiring has its own
        under Hiring ▸ Drive folders.
      </p>
      <DriveReceivers processType="Core" processId={processId} title="Folders" className="mt-6" />
    </div>
  );
}
