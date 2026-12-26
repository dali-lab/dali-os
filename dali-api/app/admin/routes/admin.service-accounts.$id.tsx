import { useState } from "react";
import { data, redirect, useFetcher, useLoaderData } from "react-router";
import type { Route } from "./+types/admin.service-accounts.$id";
import { adminTrail } from "~/admin/adminNav";
import { ServiceAccountDialog } from "~/admin/components/ServiceAccountDialog";
import { DeveloperPanels } from "~/components/developer/DeveloperPanels";
import { RecordHeader } from "~/components/os-section";
import { Button } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { StatusTag } from "~/components/ui/Pill";
import { requireAuth } from "~/lib/auth";
import { errorResponse, runDeveloperIntent } from "~/lib/developer-intents.server";
import { loadDeveloperPanel } from "~/lib/developer-panel.server";
import { isHttpError, NotFoundError } from "~/lib/http-error";
import { redirectToLogin } from "~/lib/login-next";
import { isAdmin } from "~/lib/roles";
import { loadServiceAccountFormOptions, loadServiceAccountRows } from "~/lib/service-account-panel.server";
import { policyLabel } from "~/lib/service-account-policy";
import { SERVICE_ACCOUNT_POLICIES, updateServiceAccount } from "~/lib/service-accounts.server";
import { keyAllowsTool } from "~/mcp/tool-policy";

export const handle = {
  breadcrumbTrail: (loaderData: unknown) => [
    ...adminTrail("service-accounts", true),
    { label: (loaderData as { account?: { name?: string } } | undefined)?.account?.name || "Service account" },
  ],
};

export const meta: Route.MetaFunction = () => [{ title: "Service account · Admin · DALI OS" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isAdmin(auth.user.sub))) return redirect("/");
  const accounts = await loadServiceAccountRows(auth.user.sub);
  const account = accounts.find((a) => a.id === params.id);
  if (!account) throw new Response("Not found", { status: 404 });
  const owner = { kind: "serviceAccount", serviceAccountId: account.id } as const;
  const [panel, options] = await Promise.all([loadDeveloperPanel(owner, auth.user.sub), loadServiceAccountFormOptions()]);
  return { account, panel, options, canReceiveEvents: keyAllowsTool("list_events", account.policy), isAdmin: true };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return data({ error: "Sign in again to continue." }, { status: 401 });
  if (!(await isAdmin(auth.user.sub))) return data({ error: "Only admins can manage service accounts." }, { status: 403 });
  const form = await request.formData();
  const intent = form.get("intent");
  const field = (key: string) => (typeof form.get(key) === "string" ? (form.get(key) as string) : "");

  try {
    if (intent === "update" || intent === "enable" || intent === "disable") {
      const exists = (await loadServiceAccountRows(auth.user.sub)).some((a) => a.id === params.id);
      if (!exists) throw new NotFoundError("Service account not found.");
      if (intent === "update") {
        const policy = field("policy");
        if (!(SERVICE_ACCOUNT_POLICIES as readonly string[]).includes(policy)) {
          return data({ error: "Choose what the account can act as." }, { status: 400 });
        }
        await updateServiceAccount({
          id: params.id,
          actorUserId: auth.user.sub,
          name: field("name"),
          description: field("description"),
          policy: policy as (typeof SERVICE_ACCOUNT_POLICIES)[number],
          projectId: field("projectId") || null,
          responsibleUserId: field("responsibleUserId"),
          request,
        });
        return { saved: true as const };
      }
      await updateServiceAccount({ id: params.id, actorUserId: auth.user.sub, enabled: intent === "enable", request });
      return { saved: true as const };
    }
    return await runDeveloperIntent({
      form,
      owner: { kind: "serviceAccount", serviceAccountId: params.id },
      actorUserId: auth.user.sub,
      request,
    });
  } catch (err) {
    if (isHttpError(err)) return errorResponse(err);
    throw err;
  }
}

export default function AdminServiceAccount() {
  const { account, panel, options, canReceiveEvents } = useLoaderData<typeof loader>();
  const [editing, setEditing] = useState(false);
  const toggle = useFetcher<{ error?: string }>();
  const refused = account.disabled && toggle.state === "idle" ? toggle.data?.error : undefined;
  const confirmSubmit = useConfirmSubmit();
  const action = `/admin/accounts/service-accounts/${account.id}`;
  return (
    <main className="flex flex-col gap-8">
      <RecordHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {account.name}
            <StatusTag word={account.disabled ? "Turned off" : "Active"} />
          </span>
        }
        description={
          <>
            {account.description && <span className="block">{account.description}</span>}
            <span className="block">
              Can act as {policyLabel(account.policy, account.projectName)} · Responsible: {account.responsibleName}
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <toggle.Form
              method="post"
              action={action}
              onSubmit={
                account.disabled
                  ? undefined
                  : confirmSubmit({
                      title: `Turn off ${account.name}?`,
                      description:
                        "Its keys and webhooks stop working right away. Turning it back on brings back its keys, but you turn each webhook back on yourself.",
                      confirmLabel: "Turn off",
                    })
              }
            >
              <input type="hidden" name="intent" value={account.disabled ? "enable" : "disable"} />
              <Button type="submit" variant="secondary" pending={toggle.state !== "idle"}>
                {account.disabled ? "Turn on" : "Turn off"}
              </Button>
            </toggle.Form>
          </div>
        }
      />
      {refused && (
        <Notice tone="danger">
          {account.name} is still turned off. {refused} You can change its details in Edit.
        </Notice>
      )}
      <DeveloperPanels
        panel={panel}
        action={action}
        keysDescription="Keys this account uses to call DALI OS. Keys can expire, and the responsible member gets a reminder a week before one does."
        canWrite={account.policy === "project"}
        writeHint="Only project accounts can have keys that write."
        serviceAccountPolicy={account.policy}
        showWebhooks={canReceiveEvents}
      />
      {editing && <ServiceAccountDialog action={action} options={options} account={account} onClose={() => setEditing(false)} />}
    </main>
  );
}
