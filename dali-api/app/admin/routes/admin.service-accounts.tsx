import { Plus } from "lucide-react";
import { useState } from "react";
import { Link, data, redirect, useLoaderData } from "react-router";
import { Bot } from "lucide-react";
import type { Route } from "./+types/admin.service-accounts";
import { AdminSectionHeader, adminHandle } from "~/admin/adminNav";
import { ServiceAccountDialog } from "~/admin/components/ServiceAccountDialog";
import { adminTable } from "~/admin/components/console-ui";
import { Pill } from "~/components/ui/Pill";
import { requireAuth } from "~/lib/auth";
import { cn } from "~/lib/cn";
import { isHttpError } from "~/lib/http-error";
import { redirectToLogin } from "~/lib/login-next";
import { relativeTime } from "~/lib/relative-time";
import { isAdmin } from "~/lib/roles";
import { createServiceAccount, SERVICE_ACCOUNT_POLICIES } from "~/lib/service-accounts.server";
import { loadServiceAccountFormOptions, loadServiceAccountRows } from "~/lib/service-account-panel.server";
import { policyLabel } from "~/lib/service-account-policy";

export const handle = adminHandle("service-accounts");

export const meta: Route.MetaFunction = () => [{ title: "Service accounts · Admin · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isAdmin(auth.user.sub))) return redirect("/");
  const [accounts, options] = await Promise.all([loadServiceAccountRows(auth.user.sub), loadServiceAccountFormOptions()]);
  return { accounts, options, isAdmin: true };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return data({ error: "Sign in again to continue." }, { status: 401 });
  if (!(await isAdmin(auth.user.sub))) return data({ error: "Only admins can manage service accounts." }, { status: 403 });
  const form = await request.formData();
  if (form.get("intent") !== "create") return data({ error: "Unknown action." }, { status: 400 });
  const field = (key: string) => (typeof form.get(key) === "string" ? (form.get(key) as string) : "");
  const policy = field("policy");
  if (!(SERVICE_ACCOUNT_POLICIES as readonly string[]).includes(policy)) {
    return data({ error: "Choose what the account can act as." }, { status: 400 });
  }
  try {
    const created = await createServiceAccount({
      actorUserId: auth.user.sub,
      name: field("name"),
      description: field("description"),
      policy: policy as (typeof SERVICE_ACCOUNT_POLICIES)[number],
      projectId: field("projectId") || null,
      responsibleUserId: field("responsibleUserId"),
      request,
    });
    return redirect(`/admin/accounts/service-accounts/${created.id}`);
  } catch (err) {
    if (isHttpError(err)) return data({ error: err.message }, { status: err.status });
    throw err;
  }
}

export default function AdminServiceAccounts() {
  const { accounts, options } = useLoaderData<typeof loader>();
  const [creating, setCreating] = useState(false);
  return (
    <div className="flex flex-col gap-8">
      <AdminSectionHeader
        section="accounts"
        controls={[{ key: "new", label: "New service account", icon: Plus, primary: true, onClick: () => setCreating(true) }]}
      />
      {accounts.length === 0 ? (
        <div className="rounded-os-card bg-card px-6 py-9 text-center border border-border">
          <p className="font-semibold text-foreground">No service accounts</p>
          <p className="mt-1 text-sm text-os-muted">Add one for a kiosk, a website or a bot that should keep working when people graduate.</p>
        </div>
      ) : (
        <div className={cn(adminTable.wrap, "os-scroll")}>
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                {["Account", "Can act as", "Responsible", "Keys · webhooks", "Last active"].map((label, i) => (
                  <th key={label} className={cn(adminTable.th, "uppercase tracking-wider", i === 4 && "text-right")}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id} className={adminTable.row}>
                  <td className={adminTable.td}>
                    <Link to={`/admin/accounts/service-accounts/${a.id}`} className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-os-item bg-os-well text-muted-foreground" aria-hidden>
                        <Bot className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 font-semibold text-foreground">
                          {a.name}
                          {a.disabled && (
                            <Pill dot="stopped">
                              Turned off
                            </Pill>
                          )}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">{a.description}</span>
                      </span>
                    </Link>
                  </td>
                  <td className={adminTable.td}>
                    <Pill>{policyLabel(a.policy, a.projectName)}</Pill>
                  </td>
                  <td className={cn(adminTable.td, "text-foreground")}>{a.responsibleName}</td>
                  <td className={cn(adminTable.td, "tabular-nums text-muted-foreground")}>
                    {a.keyCount} · {a.webhookCount}
                  </td>
                  <td className={cn(adminTable.td, "whitespace-nowrap text-right text-muted-foreground")}>
                    {a.lastActiveAt ? relativeTime(a.lastActiveAt) : "Never"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section aria-labelledby="how-they-work" className="max-w-3xl">
        <h2 id="how-they-work" className="mb-2 text-xs font-semibold uppercase tracking-widest text-os-muted">
          How they work
        </h2>
        <p className="text-sm text-muted-foreground">
          A service account acts on its own, not as a member, so it keeps working when people graduate. It shows in the audit log under its own name. Each one has a
          member responsible for it, who gets the expiry reminders and failed-delivery emails. Service accounts can't sign in to the site or hold Admin access.
        </p>
      </section>
      {creating && (
        <ServiceAccountDialog action="/admin/accounts/service-accounts" options={options} onClose={() => setCreating(false)} />
      )}
    </div>
  );
}
