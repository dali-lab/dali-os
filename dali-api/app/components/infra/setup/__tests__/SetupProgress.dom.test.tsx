// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import type { SetupRunView } from "~/lib/infra/setup/types";
import { SetupProgress } from "../SetupProgress";
import { buttonByText, makeRun, settle } from "./helpers";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let posted: Record<string, unknown>[] = [];
let polled = 0;
let polledRun: SetupRunView | null = null;
let reply: Record<string, unknown> = {};

async function mount(props: Record<string, unknown>) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(SetupProgress, props as never) },
    {
      path: "/api/infra/setup",
      loader: () => {
        polled += 1;
        return { run: polledRun };
      },
      action: async ({ request }) => {
        posted.push(await request.json());
        return reply;
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Stub, { initialEntries: ["/"] })))),
  );
  await settle();
}

beforeEach(() => {
  posted = [];
  polled = 0;
  polledRun = null;
  reply = {};
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const rows = () => [...document.body.querySelectorAll<HTMLElement>("li[data-step]")];
const row = (key: string) => rows().find((r) => r.dataset.step === key)!;

describe("SetupProgress", () => {
  it("shows a finished run: seven done steps, duration, site link and View infrastructure", async () => {
    await mount({ initialRun: makeRun(), infrastructureHref: "/projects/p1/infrastructure" });
    expect(document.body.textContent).toContain("Infrastructure is set up");
    expect(document.body.textContent).toContain("Started by Ada Lovelace, finished in 1 min 50 s.");
    expect(document.body.textContent).toContain("7 of 7 done");
    expect(rows().map((r) => r.dataset.status)).toEqual(Array(7).fill("done"));
    expect(row("database").textContent).toContain("Database created");
    expect(row("database").textContent).toContain("12s");
    expect(row("firstDeploy").querySelector("a")?.getAttribute("href")).toBe("https://trail-conditions-map.fly.dev");
    expect(document.body.querySelector("a[href='/projects/p1/infrastructure']")?.textContent).toBe("View infrastructure");
    expect(buttonByText("Cancel setup")).toBeUndefined();
    expect(buttonByText("Remove what setup created")).toBeUndefined();
  });

  it("calls onViewInfrastructure when no link is given", async () => {
    const onView = vi.fn();
    await mount({ initialRun: makeRun(), onViewInfrastructure: onView });
    await act(async () => buttonByText("View infrastructure")!.click());
    expect(onView).toHaveBeenCalled();
  });

  it("shows a failed step in amber with its plain error, Retry and Skip", async () => {
    const run = makeRun({
      status: "failed",
      finishedAt: null,
      steps: {
        team: { status: "failed", message: "Vaultwarden group made", error: "The GitHub team couldn't be made." },
        firstDeploy: { status: "not_started" },
      },
    });
    await mount({ initialRun: run });
    const team = row("team");
    expect(team.dataset.status).toBe("failed");
    expect(team.className).toContain("bg-os-amber/10");
    expect(team.textContent).toContain("Team access is partly done");
    expect(team.textContent).toContain("Vaultwarden group made");
    expect(team.textContent).toContain("The GitHub team couldn't be made.");
    expect(document.body.textContent).toContain("Setup needs attention");
    expect(document.body.textContent).toContain("5 of 7 done");
    await act(async () => buttonByText("Retry")!.click());
    await settle();
    expect(posted).toEqual([{ intent: "retry", step: "team", runId: "run1" }]);
    await act(async () => buttonByText("Skip")!.click());
    await settle();
    expect(posted[1]).toEqual({ intent: "skip", step: "team", runId: "run1" });
  });

  it("calls a step that did not finish by its own name when nothing was done", async () => {
    await mount({
      initialRun: makeRun({ status: "failed", steps: { connect: { status: "failed", error: "Plain." }, deployFiles: { status: "not_started" }, team: { status: "not_started" }, firstDeploy: { status: "not_started" } } }),
    });
    expect(row("connect").textContent).toContain("Connect didn't finish");
  });

  it("running: spinner on the active step, Cancel setup, and a stopping state after a cancel request", async () => {
    const run = makeRun({
      status: "running",
      finishedAt: null,
      steps: { team: { status: "running", startedAt: "2026-12-05T12:00:00.000Z" }, firstDeploy: { status: "not_started" } },
    });
    await mount({ initialRun: run });
    expect(document.body.textContent).toContain("Setting up infrastructure");
    expect(row("team").querySelector("svg.animate-spin")).toBeTruthy();
    await act(async () => buttonByText("Cancel setup")!.click());
    await settle();
    expect(posted).toEqual([{ intent: "cancel", runId: "run1" }]);
  });

  it("disables Cancel while a cancel is already requested", async () => {
    await mount({ initialRun: makeRun({ status: "running", cancelRequested: true, finishedAt: null, steps: { team: { status: "running" } } }) });
    const btn = buttonByText("Stopping after this step")!;
    expect(btn.disabled).toBe(true);
  });

  it("cancelled: not started steps, Resume setup and Remove what setup created", async () => {
    const run = makeRun({
      status: "cancelled",
      finishedAt: null,
      steps: {
        connect: { status: "not_started" },
        deployFiles: { status: "not_started" },
        team: { status: "not_started" },
        firstDeploy: { status: "not_started" },
      },
      resources: [
        { kind: "neon-project", id: "n1", name: "trail-conditions-map", step: "database" },
        { kind: "fly-app", id: "a", name: "trail-conditions-map", step: "app" },
        { kind: "github-repo", id: "r", name: "dali-lab/trail-conditions-map", step: "repo" },
      ],
    });
    await mount({ initialRun: run });
    expect(document.body.textContent).toContain("Setup was cancelled");
    expect(document.body.textContent).toContain("Cancelled after step 3.");
    expect(document.body.textContent).toContain("3 of 7 done");
    expect(row("connect").textContent).toContain("Not started");
    await act(async () => buttonByText("Resume setup")!.click());
    await settle();
    expect(posted).toEqual([{ intent: "resume", runId: "run1" }]);
  });

  it("remove asks first, lists every resource by name, and only then removes", async () => {
    const run = makeRun({
      status: "cancelled",
      resources: [
        { kind: "fly-app", id: "a", name: "trail-conditions-map", step: "app" },
        { kind: "github-repo", id: "r", name: "dali-lab/trail-conditions-map", step: "repo" },
      ],
    });
    await mount({ initialRun: run });
    await act(async () => buttonByText("Remove what setup created")!.click());
    await settle();
    expect(posted).toEqual([]);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Remove what setup created?");
    expect(text).toContain("dali-lab/trail-conditions-map");
    expect(text).toContain("Team access and the Vaultwarden group stay.");
    expect(text).toContain('Type "trail-conditions-map" to confirm');
    await typeConfirm("trail-conditions");
    await act(async () => buttonByText("Remove")!.click());
    await settle();
    expect(posted).toEqual([]);
    expect(document.body.textContent).toContain("Names don't match");
    await typeConfirm("trail-conditions-map");
    await act(async () => buttonByText("Remove")!.click());
    await settle();
    expect(posted).toEqual([{ intent: "remove", runId: "run1" }]);
  });

  async function typeConfirm(value: string) {
    const input = document.body.querySelector<HTMLInputElement>("[role='dialog'] input, dialog input, .os-modal input") ?? [...document.body.querySelectorAll<HTMLInputElement>("input")].at(-1)!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("remove does nothing when the confirm is cancelled", async () => {
    await mount({ initialRun: makeRun({ status: "cancelled", resources: [{ kind: "fly-app", id: "a", name: "x", step: "app" }] }) });
    await act(async () => buttonByText("Remove what setup created")!.click());
    await settle();
    await act(async () => buttonByText("Cancel")!.click());
    await settle();
    expect(posted).toEqual([]);
  });

  it("hides every action for someone who cannot manage setup", async () => {
    await mount({ canManage: false, initialRun: makeRun({ status: "cancelled", resources: [{ kind: "fly-app", id: "a", name: "x", step: "app" }], steps: { team: { status: "failed", error: "x" } } }) });
    for (const t of ["Retry", "Skip", "Resume setup", "Remove what setup created", "Cancel setup"]) expect(buttonByText(t)).toBeUndefined();
  });

  it("shows the Fly invite list with a copy button and link", async () => {
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await mount({ initialRun: makeRun({ flyInvite: { orgSlug: "trail", membersUrl: "https://fly.io/dashboard/trail/team", emails: ["ada@example.edu", "grace@example.edu"] } }) });
    await act(async () => buttonByText("Copy emails")!.click());
    expect(writeText).toHaveBeenCalledWith("ada@example.edu, grace@example.edu");
    expect(document.body.querySelector("a[href='https://fly.io/dashboard/trail/team']")?.textContent).toBe("Invite in Fly ↗");
    vi.unstubAllGlobals();
  });

  it("loads the run for a project when none is passed in", async () => {
    polledRun = makeRun();
    await mount({ projectId: "p1" });
    expect(polled).toBe(1);
    expect(document.body.textContent).toContain("Infrastructure is set up");
  });

  it("renders nothing when the project has no run", async () => {
    polledRun = null;
    await mount({ projectId: "p1" });
    expect(document.body.querySelector("section")).toBeNull();
  });

  it("keeps polling while the run is going and stops once it finishes", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    polledRun = makeRun({ status: "running", finishedAt: null, steps: { firstDeploy: { status: "running", message: "Running in GitHub Actions" } } });
    await mount({ projectId: "p1" });
    expect(polled).toBe(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(3100)));
    await settle();
    expect(polled).toBeGreaterThanOrEqual(2);
    polledRun = makeRun();
    await act(async () => void (await vi.advanceTimersByTimeAsync(3100)));
    await settle();
    const after = polled;
    expect(document.body.textContent).toContain("Infrastructure is set up");
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(polled).toBe(after);
  });

  it("toasts the server's message when an action fails", async () => {
    reply = { error: "That step hasn't failed." };
    await mount({ initialRun: makeRun({ status: "failed", steps: { team: { status: "failed", error: "x" } } }) });
    await act(async () => buttonByText("Retry")!.click());
    await settle();
    expect(document.body.textContent).toContain("That step hasn't failed.");
  });
});
