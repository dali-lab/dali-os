// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { InfraPage } from "../InfraPage";
import { branch, endpoint, fleet, neonProject } from "~/lib/infra/__tests__/fleet-fixture";
import { NOW, button, click, mountInRouter, pageData, text, trailsFleet, unmount } from "./page-fixture";
import { makeRun } from "../setup/__tests__/helpers";
import type { PageSetup } from "~/lib/infra/setup/page.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true })));
});
afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const mount = (data: ReturnType<typeof pageData>, setup: PageSetup | null = null) =>
  mountInRouter(createElement(InfraPage, { data, setup, now: NOW, today: "2026-12-02" }), [
    { path: "/api/infra/fly-org" },
    {
      path: "/api/infra/setup",
      loader: ({ request }) => {
        const view = new URL(request.url).searchParams.get("view");
        if (view === "options") {
          return {
            options: {
              neonOrgs: ["org-1"],
              flyOrgs: ["trails"],
              existing: { database: true, app: false, repo: false },
              suggestedName: "trail-conditions-map",
              rosterCount: 6,
              githubTeamSlug: null,
              githubOrg: "dali-lab",
            },
          };
        }
        if (view === "templates") return { templates: [] };
        return { run: null };
      },
    },
  ]);

describe("InfraPage for Core", () => {
  it("shows the status, team access, the Fly apps, each database and usage", async () => {
    await mount(pageData(trailsFleet(), { core: true }));
    const t = text();
    expect(t).toContain("Trail conditions map");
    expect(t).toContain("Everything is running");
    expect(t).toContain("1 to watch · checked 12 min ago");
    expect(t).toContain("Team access");
    expect(t).toContain("Added from staffing");
    expect(t).toContain("Lynn Conway isn't in the Fly org");
    for (const label of ["Apps on Fly", "Databases on Neon", "trails-api-prod", "Fly app · 1 of 2 machines running", "Trails database", "Default", "Memory peaked at 96% on Nov 28"]) {
      expect(t).toContain(label);
    }
    expect(t).toContain("$3.08");
    expect(t).toContain("Neon this month, est. · $90.57 last month");
    expect(t).toContain("$14.20");
    expect(t).toContain("Fly this month, est. · $31.80 last month");
    expect(t).toContain("87k");
    expect(t).toContain("requests, last 30 days");
  });

  it("has Open in Fly, Open in Neon, billing links and the gear", async () => {
    await mount(pageData(trailsFleet(), { core: true }));
    expect(button("Open in Fly ↗".replace(" ↗", ""))?.getAttribute("href")).toBe("https://fly.io/dashboard/trails");
    expect(button(/Open in Neon/)?.getAttribute("href")).toBe("https://console.neon.tech/app/org-1");
    expect(button(/Fly billing/)?.getAttribute("href")).toBe("https://fly.io/dashboard/trails/billing");
    expect(button(/Neon billing/)).toBeTruthy();
    expect(document.body.querySelector("[data-slot='settings'] a[aria-label='Settings']")).toBeTruthy();
  });

  it("offers Copy email and Invite in Fly for people missing from the Fly org", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await mount(pageData(trailsFleet(), { core: true }));
    expect(button(/Invite in Fly/)?.getAttribute("href")).toBe("https://fly.io/dashboard/trails/members");
    await click(button("Copy email"));
    expect(writeText).toHaveBeenCalledWith("lynn@example.edu");
    expect(text()).toContain("Copied 1 email");
  });

  it("shows no Fly actions when everyone is in the Fly org", async () => {
    await mount(pageData(trailsFleet({ fly: { ...trailsFleet().fly!, memberEmails: ["ada@example.edu", "lynn@example.edu"] } }), { core: true }));
    expect(text()).toContain("Everyone is in the Fly org");
    expect(button("Copy email")).toBeUndefined();
    expect(button(/Invite in Fly/)).toBeUndefined();
  });

  it("hides only the Fly count when org members couldn't be read", async () => {
    await mount(pageData(trailsFleet({ fly: { ...trailsFleet().fly!, memberEmails: null } }), { core: true }));
    expect(text()).toContain("Org members couldn't be read");
    expect(text()).toContain("Added from staffing");
  });

  it("switches the chart metric and hides Fly tabs for a database-only project", async () => {
    await mount(pageData(trailsFleet(), { core: true }));
    expect(document.body.querySelector("[aria-label='Chart metric']")?.textContent).toContain("Requests");
    expect(document.body.querySelector("[aria-label='Chart metric']")?.textContent).toContain("Errors");
    unmount();
    const dbOnly = trailsFleet({ flyOrgSlug: null, fly: null, flyDaily: [], flyCost: null, neonDaily: [{ day: "2026-12-01", compute_unit_seconds: 3600, public_network_transfer_bytes: 5 }] });
    await mount(pageData(dbOnly, { core: true }));
    const tabs = document.body.querySelector("[aria-label='Chart metric']")?.textContent ?? "";
    expect(tabs).toContain("Database compute");
    expect(tabs).not.toContain("Requests");
  });
});

describe("InfraPage tab row", () => {
  const tabs = () => [...document.body.querySelectorAll("[data-slot='tabs'] a, [data-slot='settings'] a")].map((t) => t.getAttribute("aria-label") ?? t.textContent);

  it("is Infrastructure and settings for Core, and Infrastructure leads back", async () => {
    await mount(pageData(trailsFleet(), { core: true }));
    expect(tabs()).toEqual(["Infrastructure", "Settings"]);
    await click(document.body.querySelector("[data-slot='settings'] a[aria-label='Settings']")!);
    expect(text()).not.toContain("Everything is running");
    await click([...document.body.querySelectorAll("[data-slot='tabs'] a, [data-slot='settings'] a")].find((t) => t.textContent === "Infrastructure")!);
    expect(text()).toContain("Everything is running");
  });

  it("is left out for a member, who has no settings", async () => {
    await mount(pageData(trailsFleet(), { core: false }));
    expect(tabs()).toEqual([]);
  });
});

describe("InfraPage for a member", () => {
  it("has no gear, no billing links, no team access, and a Your access line", async () => {
    await mount(pageData(trailsFleet(), { core: false, viewer: "lynn@example.edu" }));
    const t = text();
    expect(document.body.querySelector("[data-slot='settings'] a[aria-label='Settings']")).toBeNull();
    expect(button(/billing/)).toBeUndefined();
    expect(t).not.toContain("Team access");
    expect(t).toContain("Your access");
    expect(t).toContain("not in the trails Fly org yet, Core will invite you");
    expect(t).toContain("$14.20");
    expect(button(/Open in Fly/)).toBeTruthy();
  });

  it("shows no Your access line to someone who isn't staffed", async () => {
    await mount(pageData(trailsFleet(), { core: false, viewer: "stranger@example.edu" }));
    expect(text()).not.toContain("Your access");
  });
});

describe("InfraPage states", () => {
  const stoppedFleet = () => {
    const f = trailsFleet();
    f.neon!.projects[0].quota.computeTimeSeconds = 1000 * 3600;
    f.neonMonthUsage = { "np-1": { computeSeconds: 1000 * 3600, transferBytes: 0 } };
    return f;
  };

  it("shows the stopped database banner with Raise limit for Core", async () => {
    await mount(pageData(stoppedFleet(), { core: true }));
    expect(text()).toContain("The Trails database is stopped");
    expect(text()).toContain("1,000 of 1,000 CU-hours used · restarts Jan 1 or when the limit is raised");
    expect(text()).toContain("Stopped · compute limit reached");
    expect(button("Raise limit")).toBeTruthy();
  });

  it("raises the limit through the action and says so", async () => {
    await mount(pageData(stoppedFleet(), { core: true }));
    await click(button("Raise limit"));
    expect(document.body.querySelector<HTMLInputElement>("input[type='number']")!.value).toBe("2000");
    await click([...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Raise limit").pop());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/infra/action");
    expect(JSON.parse(init.body as string)).toEqual({ intent: "neon.quota.raise", projectId: "p1", neonProjectId: "np-1", computeHours: 2000 });
    expect(text()).toContain("Raised the limit for Trails database to 2,000 CU-hours");
  });

  it("shows a plain error toast when raising the limit fails", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "Neon didn't accept the request." }), { status: 502 }));
    await mount(pageData(stoppedFleet(), { core: true }));
    await click(button("Raise limit"));
    await click([...document.body.querySelectorAll("button")].filter((b) => b.textContent === "Raise limit").pop());
    expect(text()).toContain("Neon didn't accept the request.");
  });

  it("hides Raise limit from a member", async () => {
    await mount(pageData(stoppedFleet(), { core: false }));
    expect(text()).toContain("is stopped");
    expect(button("Raise limit")).toBeUndefined();
  });

  it("shows an amber banner when the Fly org token stopped working, with Fly as of that date", async () => {
    const f = trailsFleet({ flyError: { status: 401, at: "2026-12-02T10:00:00Z" } });
    await mount(pageData(f, { core: true }));
    const t = text();
    expect(t).toContain("Fly apps were last checked Dec 2");
    expect(t).toContain("The trails org token stopped working Dec 2");
    expect(t).toContain("Fly, Dec 1 to Dec 2, est.");
    expect(t).toContain("Memory peaked at 96% on Nov 28");
    expect(t).not.toContain("Everything is running");
    expect(t).toContain("Running");
  });

  it("opens Paste a new token with the org filled in", async () => {
    await mount(pageData(trailsFleet({ flyError: { status: 403, at: "2026-12-02T10:00:00Z" } }), { core: true }));
    await click(button("Paste a new token"));
    expect(text()).toContain("Link a Fly org");
    expect(document.body.querySelector<HTMLInputElement>("form input")!.value).toBe("trails");
  });

  it("gives a member the amber banner without the token button", async () => {
    await mount(pageData(trailsFleet({ flyError: { status: 401, at: "2026-12-02T10:00:00Z" } }), { core: false }));
    expect(text()).toContain("Fly apps were last checked");
    expect(button("Paste a new token")).toBeUndefined();
  });

  it("shows a database-only project, with Set up a Fly app only when setup is on", async () => {
    const f = fleet({
      neonOrgId: "org-1",
      neonProjectIds: ["np-1"],
      neonFetchedAt: "2026-12-02T11:48:00Z",
      neon: { orgId: "org-1", projects: [neonProject({ branches: [branch("b1", "production", { default: true }), branch("b2", "staging")], endpoints: [endpoint("b1", "active")] })] },
      neonCost: { plan: "launch", thisMonth: 3.08, lastMonth: 90.57, byProject: {} },
    });
    await mount(pageData(f, { core: true }));
    expect(button("Set up a Fly app")).toBeUndefined();
    expect(text()).toContain("1 database, 2 branches · checked 12 min ago");
    expect(text()).toContain("no Fly app yet");
    expect(button(/Open in Fly/)).toBeUndefined();
    expect(button(/Fly billing/)).toBeUndefined();
  });

  it("opens the Fly-only setup dialog from Set up a Fly app", async () => {
    const f = fleet({
      neonOrgId: "org-1",
      neonProjectIds: ["np-1"],
      neonFetchedAt: "2026-12-02T11:48:00Z",
      neon: { orgId: "org-1", projects: [neonProject({ branches: [branch("b1", "production", { default: true })], endpoints: [endpoint("b1", "active")] })] },
    });
    await mount(pageData(f, { core: true }), { run: null });
    await click(button("Set up a Fly app"));
    expect(text()).toContain("App on Fly");
    expect(text()).not.toContain("Database on Neon");
  });

  it("shows the setup empty state to Core when nothing is linked and setup is on", async () => {
    const data = {
      ...pageData(trailsFleet(), { core: true }),
      view: null,
      configured: false,
      config: { flyOrgSlug: null, flyAppNames: [], flyWholeOrg: false, neonOrgId: null, neonProjectIds: [], vaultwardenGroupId: null, infraEnabled: true, hasFlyReadToken: false, hasFlyWriteToken: false, hasFlyOrgToken: false },
      knownOrgs: { fly: [], neon: [], vaultGroups: null, vaultCollections: [] },
    };
    await mount(data, { run: null });
    expect(text()).toContain("Nothing is set up for this project yet");
    expect(button("Set up infrastructure")).toBeTruthy();
    expect(text()).not.toContain("No infrastructure linked");
    await click(button("Link existing"));
    expect(document.body.querySelector("form[aria-label='Infrastructure settings']")).toBeTruthy();
    expect(text()).not.toContain("Nothing is set up for this project yet");
  });

  it("shows a run that isn't finished in place of the empty state", async () => {
    const data = { ...pageData(trailsFleet(), { core: true }), view: null, configured: false };
    await mount(data, { run: makeRun({ status: "failed", steps: { team: { status: "failed", error: "The GitHub team couldn't be made." } } }) });
    expect(text()).toContain("The GitHub team couldn't be made.");
    expect(button("Retry")).toBeTruthy();
    expect(text()).not.toContain("Nothing is set up for this project yet");
  });

  it("hides a finished run from an earlier visit", async () => {
    await mount(pageData(trailsFleet(), { core: true }), { run: makeRun({ status: "finished" }) });
    expect(button("View infrastructure")).toBeUndefined();
    expect(text()).toContain("Everything is running");
  });

  it("hides Set up a Fly app from members and from projects that have Fly", async () => {
    await mount(pageData(trailsFleet(), { core: true }));
    expect(button("Set up a Fly app")).toBeUndefined();
  });

  it("says nothing is linked yet, and takes Core to settings", async () => {
    const data = { ...pageData(trailsFleet(), { core: true }), view: null, configured: false };
    await mount(data);
    expect(text()).toContain("No infrastructure linked");
    await click(button("Open settings"));
    expect(text()).not.toContain("No infrastructure linked");
    unmount();
    await mount({ ...data, core: false });
    expect(text()).toContain("No infrastructure linked");
    expect(button("Open settings")).toBeUndefined();
  });

  it("explains an empty inventory before the first check", async () => {
    const f = fleet({ flyOrgSlug: "trails", fly: null });
    await mount(pageData(f, { core: false }));
    expect(text()).toContain("The first check hasn't run yet");
  });

  it("shows a down app in a red banner", async () => {
    const f = trailsFleet();
    f.fly!.apps[1].machines = [{ ...f.fly!.apps[1].machines[0], state: "stopped", autostop: false }];
    await mount(pageData(f, { core: false }));
    expect(text()).toContain("trails-api-staging is down");
    expect(text()).toContain("No machine is running");
  });

  it("says a pasted Fly token worked, closes, and stays closed the next time one is needed", async () => {
    const broken = pageData(trailsFleet({ flyError: { status: 401, at: "2026-12-02T10:00:00Z" } }), { core: true });
    const working = pageData(trailsFleet(), { core: true });
    let show!: (data: ReturnType<typeof pageData>) => void;
    function Page() {
      const [data, setData] = useState(broken);
      show = setData;
      return createElement(InfraPage, { data, now: NOW, today: "2026-12-02" });
    }
    await mountInRouter(createElement(Page), [
      {
        path: "/api/infra/fly-org",
        action: async () => {
          show(working);
          return { ok: true, apps: 2 };
        },
      },
    ]);
    await click(button("Paste a new token"));
    const token = document.body.querySelector<HTMLInputElement>("input[type='password']")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(token, "FlyV1 x");
      token.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => token.closest("form")!.requestSubmit());
    await act(async () => {});
    expect(text()).toContain("Linked trails to Trail conditions map, 2 apps");
    expect(document.body.querySelector("input[type='password']")).toBeNull();
    await act(async () => show(broken));
    expect(document.body.querySelector("input[type='password']")).toBeNull();
  });

  it("saves settings from the gear through the config route and says so", async () => {
    const posted: FormData[] = [];
    const data = {
      ...pageData(trailsFleet(), { core: true }),
      config: { flyOrgSlug: "trails", flyAppNames: [], flyWholeOrg: true, neonOrgId: "org-1", neonProjectIds: ["np-1"], vaultwardenGroupId: null, infraEnabled: true, hasFlyReadToken: true, hasFlyWriteToken: true, hasFlyOrgToken: true },
      knownOrgs: { fly: [], neon: [], vaultGroups: null, vaultCollections: [] },
    };
    await mountInRouter(createElement(InfraPage, { data, now: NOW, today: "2026-12-02" }), [
      {
        path: "/api/infra/config",
        action: async ({ request }) => {
          posted.push(await request.formData());
          return { ok: true };
        },
      },
    ]);
    await click(document.body.querySelector("[data-slot='settings'] a[aria-label='Settings']")!);
    expect(text()).not.toContain("Everything is running");
    const form = document.body.querySelector<HTMLFormElement>("form")!;
    await act(async () => form.requestSubmit());
    await act(async () => {});
    expect(posted[0].get("projectId")).toBe("p1");
    expect(posted[0].get("flyOrgSlug")).toBe("trails");
    expect(text()).toContain("Saved the infrastructure settings");
  });

  it("shows the error when saving settings fails", async () => {
    const data = {
      ...pageData(trailsFleet(), { core: true }),
      config: { flyOrgSlug: "trails", flyAppNames: [], flyWholeOrg: true, neonOrgId: "org-1", neonProjectIds: [], vaultwardenGroupId: null, infraEnabled: true, hasFlyReadToken: true, hasFlyWriteToken: true, hasFlyOrgToken: true },
      knownOrgs: { fly: [], neon: [], vaultGroups: null, vaultCollections: [] },
    };
    await mountInRouter(createElement(InfraPage, { data, now: NOW, today: "2026-12-02" }), [
      { path: "/api/infra/config", action: async () => ({ ok: false, error: "That Vaultwarden group is already linked to Ultrasound." }) },
    ]);
    await click(document.body.querySelector("[data-slot='settings'] a[aria-label='Settings']")!);
    await click([...document.body.querySelectorAll("label")].find((l) => l.textContent === "Sweep enabled")!.querySelector("input")!);
    await act(async () => document.body.querySelector<HTMLFormElement>("form")!.requestSubmit());
    await act(async () => {});
    expect(text()).toContain("That Vaultwarden group is already linked to Ultrasound.");
  });
});
