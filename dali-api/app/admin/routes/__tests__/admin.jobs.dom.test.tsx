// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn() }));
vi.mock("~/admin/adminNav", () => ({
  AdminSectionHeader: () => null,
  adminHandle: () => ({}),
}));

import { statusCounts } from "~/components/__tests__/filter-bar-helpers";
import AdminJobs from "../admin.jobs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const job = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  description: `${name} description`,
  intervalMinutes: 5,
  defaultIntervalMinutes: 5,
  settingDefs: [],
  settings: {},
  enabled: true,
  health: "ok",
  nextRunAt: null,
  lastRunAt: null,
  lastStartedAt: null,
  lockedUntil: null,
  lastStatus: null,
  lastError: null,
  lastDurationMs: null,
  lastItems: null,
  lastFailed: null,
  lastNote: null,
  ...over,
});

const JOBS = [job("alpha"), job("bravo"), job("charlie")];
let jobs = JOBS;
let run: (name: string) => unknown = () => ({ ok: true, error: null });

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;

async function mount(url = "/") {
  router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <AdminJobs />
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
        loader: () => ({ jobs, isAdmin: true }),
      },
      { path: "/api/jobs/:name", loader: () => ({ runs: [] }), action: ({ params }) => run(params.name!) },
    ],
    { initialEntries: [url] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
  await act(async () => {});
}

const click = async (el: Element | null) => {
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const panel = () => document.querySelector("aside[data-side-panel=job]");
const side = () => router.state.location.search;
const rowButton = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("tbody button")].find((b) => b.textContent === name) ?? null;
const buttonText = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === text) ?? null;
const interval = () => document.querySelector<HTMLInputElement>("input[type=number]")!;
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  jobs = JOBS;
});

describe("admin jobs side panel", () => {
  it("opens a job from its row into the side panel", async () => {
    await mount();
    expect(panel()).toBeNull();
    await click(rowButton("bravo"));
    expect(side()).toBe("?side=job%3Abravo");
    expect(panel()?.textContent).toContain("bravo description");
    expect(panel()?.textContent).toContain("Jobs");
    expect(panel()?.textContent).toContain("2 of 3");
  });

  it("opens from the url", async () => {
    await mount("/?side=job:charlie");
    expect(panel()?.textContent).toContain("3 of 3");
  });

  it("steps through the visible list and disables the ends", async () => {
    await mount("/?side=job:alpha");
    const prev = () => document.querySelector<HTMLButtonElement>("[aria-label='Previous']")!;
    const next = () => document.querySelector<HTMLButtonElement>("[aria-label='Next']")!;
    expect(prev().disabled).toBe(true);
    await click(next());
    expect(side()).toBe("?side=job%3Abravo");
    await click(next());
    expect(side()).toBe("?side=job%3Acharlie");
    expect(next().disabled).toBe(true);
    await click(prev());
    expect(side()).toBe("?side=job%3Abravo");
  });

  it("closes from the Jobs crumb", async () => {
    await mount("/?side=job:alpha");
    await click(buttonText("Jobs"));
    expect(panel()).toBeNull();
    expect(side()).toBe("");
  });

  it("shows Save only when the interval changed", async () => {
    await mount("/?side=job:alpha");
    expect(buttonText("Save")).toBeNull();
    await type(interval(), "9");
    expect(buttonText("Save")).not.toBeNull();
  });

  it("asks before closing with unsaved changes, and keeps the panel on Keep editing", async () => {
    await mount("/?side=job:alpha");
    await type(interval(), "9");
    await click(document.querySelector("[aria-label='Close panel']"));
    expect(document.body.textContent).toContain("Discard changes?");
    await click(buttonText("Keep editing"));
    expect(panel()).not.toBeNull();
    await click(document.querySelector("[aria-label='Close panel']"));
    await click(buttonText("Discard"));
    expect(panel()).toBeNull();
  });

  it("asks before stepping with unsaved changes", async () => {
    await mount("/?side=job:alpha");
    await type(interval(), "9");
    await click(document.querySelector("[aria-label='Next']"));
    expect(document.body.textContent).toContain("Discard changes?");
    expect(side()).toBe("?side=job:alpha");
  });

  it("closes without asking when nothing changed", async () => {
    await mount("/?side=job:alpha");
    await click(document.querySelector("[aria-label='Close panel']"));
    expect(document.body.textContent).not.toContain("Discard changes?");
    expect(panel()).toBeNull();
  });
});

describe("counts above the list", () => {
  it("count what needs a look and what is paused, within the search", async () => {
    await mount("/?q=a");
    expect(statusCounts()).toEqual(["All3", "Needs attention0", "Paused0"]);
    act(() => root.unmount());
    container.remove();
    await mount("/?q=bravo&status=paused");
    expect(statusCounts()).toEqual(["All1", "Needs attention0", "Paused0"]);
    expect(container.querySelector("[aria-pressed=true]")!.textContent).toBe("Paused0");
  });
});

describe("running a job", () => {
  const failing = (name: string) => job(name, { health: "failing", lastStatus: "Error", lastError: "boom" });
  const toasts = () => document.querySelector("[data-toasts]")!.textContent;
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));

  async function runFrom(scope: ParentNode | null) {
    const buttons = [...scope!.querySelectorAll<HTMLButtonElement>("button")];
    await click(buttons.find((b) => (b.getAttribute("aria-label") ?? b.textContent) === "Retry now") ?? null);
    const confirm = [...document.querySelectorAll<HTMLElement>("[role=dialog]")].at(-1)!;
    await click([...confirm.querySelectorAll("button")].find((b) => b.textContent === "Run now")!);
  }

  it("says each job ran after it leaves the filtered list", async () => {
    jobs = [failing("alpha"), failing("bravo")];
    const finish: Record<string, () => void> = {};
    run = (name) =>
      new Promise((resolve) => {
        finish[name] = () => {
          jobs = jobs.map((j) => (j.name === name ? job(name, { lastStatus: "Success" }) : j));
          resolve({ ok: true, error: null });
        };
      });
    await mount("/?status=attention");
    await runFrom(rowButton("alpha")!.closest("tr"));
    await runFrom(rowButton("bravo")!.closest("tr"));
    finish.alpha();
    await settle();
    expect(rowButton("alpha")).toBeNull();
    expect(toasts()).toContain("alpha ran");
    finish.bravo();
    await settle();
    expect(toasts()).toContain("bravo ran");
    expect(toasts()!.split("alpha ran")).toHaveLength(2);
  });

  it("keeps an open panel and its unsaved interval after its job leaves the filter", async () => {
    jobs = [failing("alpha")];
    run = () => {
      jobs = [job("alpha", { lastStatus: "Success" })];
      return { ok: true, error: null };
    };
    await mount("/?status=attention&side=job:alpha");
    expect(panel()?.textContent).toContain("1 of 1");
    await type(interval(), "9");
    await runFrom(panel());
    await settle();
    expect(rowButton("alpha")).toBeNull();
    expect(interval().value).toBe("9");
    expect(panel()?.textContent).not.toMatch(/\d of \d/);
    expect(document.querySelector("[aria-label='Next']")).toBeNull();
  });
});
