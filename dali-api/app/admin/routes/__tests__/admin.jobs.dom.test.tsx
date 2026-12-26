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
        loader: () => ({ jobs: JOBS, isAdmin: true }),
      },
      { path: "/api/jobs/:name", loader: () => ({ runs: [] }) },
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
