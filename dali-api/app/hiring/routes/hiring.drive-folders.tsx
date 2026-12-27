// Hiring ▸ Drive folders: where hiring forms, application templates and
// rubrics land. The Hiring counterpart of Core ▸ Drive folders.

import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/hiring.drive-folders";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { HIRING_PROCESS_ID } from "~/lib/process-ids";
import { ensureHiringFolder } from "~/drive/lib/drive-roots.server";
import { DriveReceivers } from "~/components/drive/DriveReceivers";

export const meta: Route.MetaFunction = () => [{ title: "Drive folders · Hiring · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");
  return { processId: HIRING_PROCESS_ID, hiringFolderId: await ensureHiringFolder(auth.user.sub) };
}

export default function HiringDriveFoldersPage() {
  const { processId, hiringFolderId } = useLoaderData<typeof loader>();
  return (
    <div className="max-w-reading">
      <PageTitle hidden>Drive folders</PageTitle>
      <p className="text-sm text-muted-foreground">
        Where hiring files its forms and application templates. Each slot takes any folder inside
        the Hiring folder in Core, and you can also mark a folder from its Folder settings in Drive.
      </p>
      <DriveReceivers processType="HiringCycle" processId={processId} within={hiringFolderId} title="Folders" className="mt-6" />
    </div>
  );
}
