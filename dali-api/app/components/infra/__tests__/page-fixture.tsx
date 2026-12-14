import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { teamAccess, ownAccess, ownAccessLine } from "~/lib/infra/infra-access";
import { buildInfraView, chartSeries } from "~/lib/infra/infra-view";
import type { InfraPageData } from "~/lib/infra/infra-page-types";
import type { ProjectFleet } from "~/lib/infra/dashboard.server";
import type { RosterPerson } from "~/lib/infra/vault-scope";
import { app, branch, day, endpoint, fleet, machine, neonProject } from "~/lib/infra/__tests__/fleet-fixture";

export const NOW = new Date("2026-12-02T12:00:00Z");

export const roster: RosterPerson[] = [
  { userId: "1", name: "Ada Lovelace", email: "ada@example.edu" },
  { userId: "2", name: "Lynn Conway", email: "lynn@example.edu" },
];

export function trailsFleet(over: Partial<ProjectFleet> = {}): ProjectFleet {
  return fleet({
    flyOrgSlug: "trails",
    neonOrgId: "org-1",
    neonProjectIds: ["np-1"],
    flyFetchedAt: "2026-12-02T11:48:00Z",
    neonFetchedAt: "2026-12-02T11:48:00Z",
    fly: {
      orgSlug: "trails",
      memberEmails: ["ada@example.edu"],
      apps: [
        app("trails-api-prod", [machine({ id: "1", appName: "trails-api-prod" }), machine({ id: "2", state: "stopped" })]),
        app("trails-api-staging"),
      ],
    },
    neon: {
      orgId: "org-1",
      projects: [
        neonProject({
          branches: [branch("b1", "production", { default: true, logicalSizeBytes: 121 * 1024 * 1024 }), branch("b2", "staging")],
          endpoints: [endpoint("b1", "active"), endpoint("b2", "idle")],
        }),
      ],
    },
    neonAccess: { grants: { "np-1": ["ada@example.edu", "lynn@example.edu"] } },
    flyDaily: [
      day("2026-12-01", "trails-api-prod", { requests: 87_000, errors_5xx: 9 }),
      day("2026-11-28", "trails-api-staging", { memory_peak_bytes: 960, memory_total_bytes: 1000 }),
    ],
    neonCost: { plan: "launch", thisMonth: 3.08, lastMonth: 90.57, byProject: {} },
    flyCost: { thisMonth: 14.2, lastMonth: 31.8 },
    ...over,
  });
}

export function pageData(f: ProjectFleet, opts: { core: boolean; admin?: boolean; viewer?: string }): InfraPageData {
  const view = buildInfraView(f, NOW);
  const own = opts.core ? null : ownAccess(f, roster, opts.viewer ?? "lynn@example.edu");
  return {
    project: { id: "p1", name: "Trail conditions map" },
    core: opts.core,
    canLink: opts.admin ?? opts.core,
    configured: true,
    view,
    chart: chartSeries(f),
    access: opts.core ? teamAccess(f, roster) : null,
    own,
    ownLine: own ? ownAccessLine(own) : null,
    vaultManage: null,
    vaultOrgUrl: null,
    vaultGroupUrl: null,
    flyOrgSlug: f.flyOrgSlug,
    neonOrgId: f.neonOrgId,
    neonPlan: f.neonPlan,
    setupFlyOrg: f.flyError ? f.flyOrgSlug : null,
    config: null,
    knownOrgs: null,
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

export async function mountInRouter(
  element: ReactElement,
  routes: { path: string; action?: (a: { request: Request }) => unknown; loader?: (a: { request: Request }) => unknown }[] = [],
) {
  const Stub = createRoutesStub([
    { path: "/", loader: () => null, Component: () => element },
    ...routes.map((r) => ({ path: r.path, action: r.action as never, loader: r.loader as never })),
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root!.render(createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/"] })))),
  );
  await act(async () => {});
}

export function unmount() {
  if (root) act(() => root!.unmount());
  container?.remove();
  document.body.innerHTML = "";
  root = null;
}

export const text = () => document.body.textContent ?? "";
export const button = (label: string | RegExp) =>
  [...document.body.querySelectorAll<HTMLElement>("button, a")].find((b) =>
    typeof label === "string" ? b.textContent?.trim() === label : label.test(b.textContent ?? ""),
  );
export async function click(el: Element | undefined) {
  if (!el) throw new Error("element not found");
  await act(async () => {
    (el as HTMLElement).click();
  });
}
