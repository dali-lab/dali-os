// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import type { SetupFormOptions } from "~/lib/infra/setup/types";
import { SetupDialog } from "../SetupDialog";
import { buttonByText, fieldByLabel, makeRun, typeInto } from "./helpers";

const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const baseOptions: SetupFormOptions = {
  neonOrgs: ["org-dali-lab"],
  flyOrgs: ["trail-conditions-map"],
  existing: { database: false, app: false, repo: false },
  suggestedName: "trail-conditions-map",
  rosterCount: 6,
  githubTeamSlug: null,
  githubOrg: "dali-lab",
};

let container: HTMLDivElement;
let root: Root;
let formOptions: SetupFormOptions;
let posted: Record<string, any>[] = [];
let checkReply: (body: Record<string, any>) => Record<string, unknown>;
let startReply: Record<string, unknown>;
const onClose = vi.fn();
const onStarted = vi.fn();

async function mount(props: Record<string, unknown> = {}) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement(SetupDialog, { open: true, onClose, onStarted, projectId: "p1", projectName: "Trail conditions map", ...props } as never),
    },
    {
      path: "/api/infra/setup",
      loader: ({ request }) => {
        const view = new URL(request.url).searchParams.get("view");
        if (view === "options") return { options: formOptions };
        if (view === "templates") {
          return {
            templates: [
              { name: "react-router-postgres-template", description: "Full-stack React and Postgres", pushedAt: null, badge: "adds-files" },
              { name: "crud-template-backend-prisma", description: "Express and Prisma API", pushedAt: null, badge: "deploys" },
            ],
          };
        }
        return null;
      },
      action: async ({ request }) => {
        const body = await request.json();
        posted.push(body);
        return body.intent === "check" ? checkReply(body) : startReply;
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(ToastProvider, null, createElement(Stub, { initialEntries: ["/"] }))));
  await settle();
  await settle(450);
}

const submit = () => document.body.querySelector<HTMLButtonElement>("button[type='submit']")!;
const text = () => document.body.textContent ?? "";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  formOptions = baseOptions;
  posted = [];
  checkReply = (b) => ({ ...(b.token ? { token: { ok: true, orgSlug: b.orgSlug } } : {}), ...(b.appName ? { name: { ok: true, appName: b.appName } } : {}) });
  startReply = { ok: true, run: makeRun({ status: "running" }) };
  onClose.mockReset();
  onStarted.mockReset();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("SetupDialog", () => {
  it("shows every part for a project with nothing set up and the size line", async () => {
    await mount();
    expect(text()).toContain("Set up infrastructure");
    expect(text()).toContain("For Trail conditions map");
    for (const t of ["Database", "App", "Code", "Connect them"]) expect(text()).toContain(t);
    expect(text()).toContain("Size: shared 1x, 1 GB in Virginia · sleeps when idle");
    expect(text()).toContain("trail-conditions-map.fly.dev");
    expect(text()).toContain("GitHub team trail-conditions-map, 6 members");
    expect(fieldByLabel("App name").value).toBe("trail-conditions-map");
  });

  it("checks the app name against Fly and enables Set up when it passes", async () => {
    await mount();
    expect(submit().disabled).toBe(false);
    expect(posted.find((p) => p.intent === "check")).toMatchObject({ orgSlug: "trail-conditions-map", appName: "trail-conditions-map", projectId: "p1" });
  });

  it("shows a taken name inline and keeps Set up disabled", async () => {
    checkReply = (b) => ({ name: { ok: false, appName: b.appName, error: "Another Fly app already uses this name." } });
    await mount();
    expect(text()).toContain("Another Fly app already uses this name.");
    expect(submit().disabled).toBe(true);
  });

  it("re-checks the name as it is edited and clears the error", async () => {
    checkReply = (b) => ({ name: b.appName === "trail-map" ? { ok: true, appName: b.appName } : { ok: false, appName: b.appName, error: "Another Fly app already uses this name." } });
    await mount();
    expect(submit().disabled).toBe(true);
    await typeInto(fieldByLabel("App name"), "trail-map");
    await settle(450);
    expect(text()).not.toContain("Another Fly app already uses this name.");
    expect(submit().disabled).toBe(false);
  });

  it("blocks a badly formed name without asking Fly", async () => {
    await mount();
    const before = posted.length;
    await typeInto(fieldByLabel("App name"), "Bad Name");
    await settle(450);
    expect(posted.length).toBe(before);
    expect(submit().disabled).toBe(true);
  });

  it("checks a pasted org token and shows it works", async () => {
    formOptions = { ...baseOptions, flyOrgs: [] };
    await mount();
    expect(text()).toContain("New org in Fly ↗");
    expect(document.body.querySelector("a[href='https://fly.io/dashboard/trail-conditions-map/tokens']")?.textContent).toBe("Create token ↗");
    expect(submit().disabled).toBe(true);
    await typeInto(fieldByLabel("Org token"), "FlyV1 fm2_abcdef");
    await settle(450);
    await settle(450);
    expect(text()).toContain("Token works for trail-conditions-map");
    expect(posted.find((p) => p.intent === "check" && p.token)).toMatchObject({ orgSlug: "trail-conditions-map", token: "FlyV1 fm2_abcdef" });
    expect(submit().disabled).toBe(false);
  });

  it("shows a rejected token inline and keeps Set up disabled", async () => {
    formOptions = { ...baseOptions, flyOrgs: [] };
    checkReply = (b) => (b.token ? { token: { ok: false, orgSlug: b.orgSlug, error: "Fly didn't accept this token for trail-conditions-map. It needs to be an org token for that org." } } : {});
    await mount();
    await typeInto(fieldByLabel("Org token"), "FlyV1 fm2_nope");
    await settle(450);
    await settle(450);
    expect(text()).toContain("Fly didn't accept this token for trail-conditions-map.");
    expect(submit().disabled).toBe(true);
  });

  it("sends the options and the pasted token to start, then reports the run and closes", async () => {
    formOptions = { ...baseOptions, flyOrgs: [] };
    await mount();
    await typeInto(fieldByLabel("Org token"), "FlyV1 fm2_abcdef");
    await settle(450);
    await settle(450);
    await act(async () => submit().click());
    await settle();
    const start = posted.find((p) => p.intent === "start")!;
    expect(start.flyToken).toBe("FlyV1 fm2_abcdef");
    expect(start.options).toEqual({
      connect: true,
      database: { orgId: "org-dali-lab", name: "trail-conditions-map", stagingBranch: true },
      app: { orgSlug: "trail-conditions-map", name: "trail-conditions-map", size: "shared-1x-1gb" },
      repo: { template: "", name: "trail-conditions-map", teamAccess: true },
    });
    expect(onStarted).toHaveBeenCalledWith(expect.objectContaining({ id: "run1" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("does not send a token for an org that is already linked", async () => {
    await mount();
    await act(async () => submit().click());
    await settle();
    expect(posted.find((p) => p.intent === "start")).not.toHaveProperty("flyToken");
  });

  it("lets each part be left out", async () => {
    await mount();
    const boxes = [...document.body.querySelectorAll<HTMLInputElement>("input[type='checkbox']")];
    const db = boxes[0];
    await act(async () => db.click());
    expect(document.body.textContent).not.toContain("Staging branch");
    await act(async () => submit().click());
    await settle();
    expect(posted.find((p) => p.intent === "start")!.options).not.toHaveProperty("database");
  });

  it("keeps Set up disabled with nothing chosen", async () => {
    await mount();
    for (const box of [...document.body.querySelectorAll<HTMLInputElement>("input[type='checkbox']")].filter((b) => /Database|App|Code/.test(b.closest("label")?.textContent ?? "") && !b.closest("label")?.textContent?.includes("Connect"))) {
      if (box.checked && !box.disabled && /^(Database|App|Code)/.test(box.closest("label")?.textContent ?? "")) await act(async () => box.click());
    }
    expect(submit().disabled).toBe(true);
  });

  it("shows the server's message when start fails and stays open", async () => {
    startReply = { error: "Setup is already running for this project." };
    await mount();
    await act(async () => submit().click());
    await settle();
    expect(text()).toContain("Setup is already running for this project.");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers only the Fly app when opened for a database-only project", async () => {
    formOptions = { ...baseOptions, existing: { database: true, app: false, repo: false } };
    await mount({ only: "app" });
    expect(text()).toContain("Set up a Fly app");
    expect(text()).not.toContain("on Neon");
    expect(text()).not.toContain("on GitHub");
    await act(async () => submit().click());
    await settle();
    const options = posted.find((p) => p.intent === "start")!.options;
    expect(Object.keys(options).sort()).toEqual(["app", "connect"]);
  });

  it("disables parts the project already has", async () => {
    formOptions = { ...baseOptions, existing: { database: true, app: false, repo: true } };
    await mount();
    expect(text()).toContain("This project already has a database.");
    expect(text()).toContain("This project already has a repo.");
    await act(async () => submit().click());
    await settle();
    expect(Object.keys(posted.find((p) => p.intent === "start")!.options).sort()).toEqual(["app", "connect"]);
  });

  it("changes the machine size from a short list", async () => {
    await mount();
    await act(async () => buttonByText("Change")!.click());
    expect(document.body.querySelector("[aria-label='Machine size']")).toBeTruthy();
  });

  it("uses the lab's wording only: no first person and no em dashes", async () => {
    await mount();
    expect(text()).not.toContain(String.fromCharCode(0x2014));
    expect(text()).not.toMatch(/\b(we|my|our)\b/i);
    expect(text()).not.toContain("about two minutes");
    expect(text()).not.toContain("costs almost nothing");
  });
});
