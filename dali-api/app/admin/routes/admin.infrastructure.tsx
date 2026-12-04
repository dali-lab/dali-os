// Admin → Infrastructure. The Core console: what needs a person across every
// project's Fly apps, Neon databases and Vaultwarden groups, and one row per
// project. Renders from the cached sweeps, never from live provider calls;
// "Check now" runs the sweep again. Behind the `infra-dashboard` flag.

import { redirect, useLoaderData } from "react-router";
import { AlertTriangle, RefreshCw } from "lucide-react";
import type { Route } from "./+types/admin.infrastructure";
import { adminHandle } from "~/admin/adminNav";
import { ConsoleFigures } from "~/components/infra/ConsoleFigures";
import { NeedsYou } from "~/components/infra/NeedsYou";
import { ProjectsTable } from "~/components/infra/ProjectsTable";
import { useInfraAction } from "~/components/infra/useInfraAction";
import { useOsChrome } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { buildConsole, hasInfrastructure } from "~/lib/infra/console-model";
import { loadConsoleInput } from "~/lib/infra/console.server";
import { recordNeedsYouCount } from "~/lib/infra/needs-count.server";
import { infraCryptoConfigured } from "~/lib/infra/crypto.server";
import { relativeAgo } from "~/lib/infra/infra-view";
import { neonConfigured } from "~/lib/infra/neon.server";
import { vaultwardenConfigured, vaultwardenSyncConfigured } from "~/lib/infra/vaultwarden.server";

export const handle = adminHandle("infrastructure");

export const meta: Route.MetaFunction = () => [{ title: "Infrastructure · Admin · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) return redirect("/");
  if (!(await isFeatureEnabled("infra-dashboard", auth.user.sub, roles, request))) {
    return redirect("/admin");
  }

  const now = new Date();
  const input = await loadConsoleInput(now);
  const view = buildConsole(input);
  await recordNeedsYouCount(view.needs.length).catch(() => undefined);

  return {
    isAdmin: roles.isAdmin,
    now: now.toISOString(),
    lastSweep: input.lastSweep,
    warnings: {
      crypto: !infraCryptoConfigured(),
      neon: !neonConfigured(),
      vaultSync: vaultwardenConfigured() && !vaultwardenSyncConfigured(),
    },
    view,
    prUrls: input.prUrls,
    protectedFly: input.protectedFly,
    protectedNeon: input.protectedNeon,
    fleets: Object.fromEntries(input.projects.filter(hasInfrastructure).map((p) => [p.projectId, p])),
    linkProjects: input.projects.map((p) => ({ projectId: p.projectId, name: p.name, flyOrgSlug: p.flyOrgSlug })),
  };
}

type Data = Route.ComponentProps["loaderData"];

function ConfigWarnings({ warnings }: { warnings: Data["warnings"] }) {
  const lines: string[] = [];
  if (warnings.crypto) lines.push("INFRA_SECRET_KEY is not set, so Fly tokens can't be stored and Fly actions are unavailable.");
  if (warnings.neon) lines.push("INFRA_NEON_API_KEY is not set, so Neon inventory, usage and actions are unavailable.");
  if (warnings.vaultSync) {
    lines.push("VAULTWARDEN_ORG_CLIENT_ID and VAULTWARDEN_ORG_CLIENT_SECRET are not set, so people can't be added to Vaultwarden groups.");
  }
  if (lines.length === 0) return null;
  return (
    <div className="flex items-start gap-2 rounded-os-item bg-os-amber/10 px-4 py-3 text-sm text-os-amber">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <ul className="flex flex-col gap-0.5">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

export default function AdminInfrastructure() {
  const data = useLoaderData<typeof loader>();
  const { pageTitle } = useOsChrome();
  const { run, busy } = useInfraAction();
  const checked = relativeAgo(data.lastSweep, new Date(data.now));

  return (
    <div className="flex max-w-6xl flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className={pageTitle}>Infrastructure</h1>
          <p className="mt-1 text-sm text-os-grey">{checked ? `Checked ${checked}` : "Not checked yet"}</p>
        </div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => run({ intent: "refresh" }, "The check finished", { endpoint: "/api/infra/registry" })}
        >
          <RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
          Check now
        </Button>
      </header>

      <ConfigWarnings warnings={data.warnings} />
      <ConsoleFigures figures={data.view.figures} />
      <NeedsYou items={data.view.needs} isAdmin={data.isAdmin} prUrls={data.prUrls} linkProjects={data.linkProjects} />
      <ProjectsTable
        rows={data.view.rows}
        withoutInfra={data.view.withoutInfra}
        fleets={data.fleets}
        manage={{ isAdmin: data.isAdmin, protectedFly: data.protectedFly, protectedNeon: data.protectedNeon }}
      />
    </div>
  );
}
