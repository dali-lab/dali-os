import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/core.settings";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { CORE_PROCESS_ID } from "~/lib/process-ids";
import { coreHandle } from "~/core/coreNav";
import { getCoreChannelId, saveCoreChannel } from "~/core/lib/core-channel.server";
import { CoreChannelForm } from "~/core/components/CoreChannelForm";
import { DriveReceivers } from "~/components/drive/DriveReceivers";
import { PageTitle } from "~/components/PageTitle";
import { SettingsLinkSection } from "~/components/SettingsLinkSection";

export const handle = coreHandle("settings");

export const meta: Route.MetaFunction = () => [{ title: "Core settings · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub, request))) return redirect("/");
  return { channelId: await getCoreChannelId() };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return Response.json({ ok: false, error: "Sign in again." }, { status: 401 });
  if (!(await isCore(auth.user.sub, request))) {
    return Response.json({ ok: false, error: "Only Core can change this." }, { status: 403 });
  }
  const form = await request.formData();
  const result = await saveCoreChannel(String(form.get("channel") ?? ""));
  return Response.json(result, { status: result.ok ? 200 : 400 });
}

export default function CoreSettingsPage() {
  const { channelId } = useLoaderData<typeof loader>();
  return (
    <div className="flex max-w-reading flex-col gap-4">
      <PageTitle hidden>Core settings</PageTitle>
      <SettingsLinkSection
        title="Roles & domains"
        description="Who holds which role, and each person's level in each domain."
        link={{ label: "Open", to: "/core/access" }}
      />
      <CoreChannelForm channelId={channelId} />
      <DriveReceivers
        processType="Core"
        processId={CORE_PROCESS_ID}
        title="Folders"
        description="Where new meeting notes, agreements and templates are saved. Pick any folder inside Core."
      />
      <SettingsLinkSection
        title="Email templates"
        description="The words in every email the app sends."
        link={{ label: "Open", to: "/core/communications/email" }}
      />
    </div>
  );
}
