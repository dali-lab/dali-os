// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { ManageProject, stateTone } from "../ManageProject";
import { app, branch, endpoint, fleet, machine, neonProject } from "~/lib/infra/__tests__/fleet-fixture";
import { button, click, mountInRouter, text, unmount } from "./page-fixture";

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

const project = (over = {}) =>
  fleet({
    projectId: "p1",
    name: "Deserto",
    flyOrgSlug: "deserto",
    neonOrgId: "org",
    neonProjectIds: ["np-1"],
    fly: { orgSlug: "deserto", apps: [app("deserto-web", [machine({ id: "m1", name: "web-1", appName: "deserto-web" })]), app("dali-api-prod")] },
    neon: {
      orgId: "org",
      projects: [
        neonProject({
          name: "Deserto db",
          branches: [branch("b0", "main", { default: true }), branch("b1", "feature-x")],
          endpoints: [endpoint("b0", "active")],
        }),
      ],
    },
    ...over,
  });

const mount = (p = project(), data = { isAdmin: true, protectedFly: ["dali-api-prod"], protectedNeon: [] as string[] }) =>
  mountInRouter(createElement(ManageProject, { project: p, data }));

const aria = (label: string) => document.body.querySelector<HTMLElement>(`button[aria-label='${label}']`);
const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string));
const confirmButton = (label: string) => [...document.body.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === label).pop();

describe("ManageProject Fly", () => {
  it("stops a machine after a confirm and says so in a toast", async () => {
    await mount();
    await click(aria("Stop") ?? undefined);
    expect(text()).toContain("Stop web-1?");
    await click(confirmButton("stop"));
    expect(bodies()).toEqual([{ intent: "fly.machine", projectId: "p1", app: "deserto-web", machineId: "m1", kind: "stop" }]);
    expect(text()).toContain("Stopped machine web-1");
  });

  it("shows the plain failure as a toast, never the raw provider text", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "Fly didn't accept the org token. Paste a new one to continue." }), { status: 502 }));
    await mount();
    await click(aria("Restart") ?? undefined);
    await click(confirmButton("restart"));
    expect(text()).toContain("Fly didn't accept the org token. Paste a new one to continue.");
  });

  it("asks for the app's name before destroying it", async () => {
    await mount();
    await click(aria("Destroy app") ?? undefined);
    expect(text()).toContain("Destroy app “deserto-web”?");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("marks protected apps and offers no destroy for them", async () => {
    await mount();
    expect(text()).toContain("Protected");
    expect(document.body.querySelectorAll("button[aria-label='Destroy app']")).toHaveLength(1);
  });

  it("hides destroy from Core who isn't an admin", async () => {
    await mount(project(), { isAdmin: false, protectedFly: [], protectedNeon: [] });
    expect(aria("Destroy app")).toBeNull();
    expect(aria("Destroy machine")).toBeNull();
    expect(aria("Stop")).toBeTruthy();
  });

  it("shows machines read only without a Fly write token", async () => {
    await mount(project({ hasFlyWriteToken: false }));
    expect(text()).toContain("Read only");
    expect(aria("Stop")).toBeNull();
  });
});

describe("ManageProject Neon", () => {
  it("deletes a branch only after its name is typed", async () => {
    await mount();
    await click(aria("Delete branch feature-x") ?? undefined);
    expect(text()).toContain("Delete branch “feature-x”?");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("suspends a compute and toasts the result", async () => {
    await mount();
    await click(aria("Suspend") ?? undefined);
    await click(confirmButton("suspend"));
    expect(bodies()[0]).toMatchObject({ intent: "neon.endpoint", neonProjectId: "np-1", endpointId: "ep-b0", kind: "suspend" });
    expect(text()).toContain("Suspended compute ep-b0");
  });

  it("sets limits after the warning and toasts which database", async () => {
    await mount();
    await click(aria("Set limits") ?? undefined);
    const compute = [...document.body.querySelectorAll<HTMLInputElement>("input")].find((i) => i.closest("label")?.textContent?.includes("Compute"))!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(compute, "1500");
      compute.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Save limits"));
    await click(confirmButton("Set"));
    expect(bodies()[0]).toEqual({ intent: "neon.quota", projectId: "p1", neonProjectId: "np-1", quota: { compute_time_seconds: 5_400_000 } });
    expect(text()).toContain("Saved the limits for Deserto db");
  });

  const limited = () =>
    project({
      neon: {
        orgId: "org",
        projects: [
          neonProject({
            name: "Deserto db",
            branches: [branch("b0", "main", { default: true })],
            endpoints: [endpoint("b0", "active")],
            quota: { activeTimeSeconds: null, computeTimeSeconds: 3_600_000, writtenDataBytes: null, dataTransferBytes: null, logicalSizeBytes: 5e9 },
          }),
        ],
      },
    });

  it("clears a limit that is emptied and leaves the others alone", async () => {
    await mount(limited());
    await click(aria("Set limits") ?? undefined);
    const compute = [...document.body.querySelectorAll<HTMLInputElement>("input")].find((i) => i.closest("label")?.textContent?.includes("Compute"))!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(compute, "");
      compute.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Save limits"));
    await click(confirmButton("Set"));
    expect(bodies()[0].quota).toEqual({ compute_time_seconds: 0 });
  });

  it("closes the limits without asking or posting when nothing changed", async () => {
    await mount(limited());
    await click(aria("Set limits") ?? undefined);
    await click(button("Save limits"));
    expect(text()).not.toContain("Set project limits?");
    expect(button("Save limits")).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps limits and deletes away from protected databases", async () => {
    await mount(project(), { isAdmin: true, protectedFly: [], protectedNeon: ["np-1"] });
    expect(aria("Set limits")).toBeNull();
    expect(aria("Delete project")).toBeNull();
    expect(aria("Delete branch feature-x")).toBeNull();
  });
});

describe("stateTone", () => {
  it("is ok when running, idle when parked, and warn otherwise", () => {
    expect(stateTone("started")).toBe("ok");
    expect(stateTone("active")).toBe("ok");
    for (const s of ["idle", "stopped", "suspended"]) expect(stateTone(s)).toBe("idle");
    expect(stateTone("init")).toBe("warn");
  });

  it("says when a database project has no computes", async () => {
    await mount(project({ neon: { orgId: "org", projects: [neonProject({ name: "Deserto db", branches: [branch("b0", "main", { default: true })], endpoints: [] })] } }));
    expect(text()).toContain("No computes on this project.");
  });
});
