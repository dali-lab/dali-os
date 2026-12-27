import { settingsHandle } from "~/components/settings/settings-tabs";
import { useLoaderData } from "react-router";
import { DeveloperPanels } from "~/components/developer/DeveloperPanels";
import { runDeveloperIntent, errorResponse } from "~/lib/developer-intents.server";
import { loadDeveloperPanel } from "~/lib/developer-panel.server";
import { DEVELOPER_ACCESS } from "~/lib/developer-access";
import { requireLabViewer } from "~/lib/lab-viewer.server";
import type { Route } from "./+types/settings.developer";

export const handle = settingsHandle("developer");
export const meta: Route.MetaFunction = () => [{ title: "API keys & webhooks · Settings · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const { userId } = await requireLabViewer(request, DEVELOPER_ACCESS);
  return { panel: await loadDeveloperPanel({ kind: "user", userId }, userId) };
}

export async function action({ request }: Route.ActionArgs) {
  const { userId } = await requireLabViewer(request, DEVELOPER_ACCESS);
  try {
    return await runDeveloperIntent({
      form: await request.formData(),
      owner: { kind: "user", userId },
      actorUserId: userId,
      request,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

export default function SettingsDeveloper() {
  const { panel } = useLoaderData<typeof loader>();
  return (
    <DeveloperPanels
      panel={panel}
      action="/settings/developer"
      keysDescription="Let a script or bot use DALI OS as you, through the same tools Ask DALI uses. A key can do what you can do as a member, never Core or Admin work."
    />
  );
}
