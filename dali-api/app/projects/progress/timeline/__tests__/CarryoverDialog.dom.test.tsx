// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import { ToastProvider } from "~/components/ui/toast";
import { boardData, cleanup as cleanupHarness, click, flush, mockFetch, render as renderTab, start, DAY } from "../../__tests__/harness";
import { CarryoverDialog, carryoverToast, rowDetail, sprintsLabel } from "../CarryoverDialog";
import { termHasDatedEpics } from "../TimelineControls";

const LIST_URL = "/api/projects/p1/epics/carryover";
const listing = {
  sourceTerm: "26S",
  targetTerm: "26F",
  epics: [
    { id: "e1", title: "Search", startsAt: null, endsAt: "x", startSprint: 3, endSprint: 7, openStories: 2, openTasks: 5 },
    { id: "e2", title: "Onboarding", startsAt: null, endsAt: "x", startSprint: 9, endSprint: 9, openStories: 1, openTasks: 1 },
  ],
};

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
  cleanupHarness();
  vi.unstubAllGlobals();
});

async function renderDialog(opts: { flag?: boolean; open?: boolean; onClose?: () => void } = {}) {
  const onClose = opts.onClose ?? vi.fn();
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <FeatureFlagsProvider flags={{ "epic-story-management": opts.flag ?? true }}>
            <ToastProvider>
              <CarryoverDialog projectId="p1" open={opts.open ?? true} onClose={onClose} />
            </ToastProvider>
          </FeatureFlagsProvider>
        ),
      },
    ],
    { initialEntries: ["/"] },
  );
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<RouterProvider router={router} />);
  });
  await flush();
  await flush();
  return { onClose };
}

function boxes(): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>('[role=dialog] input[type=checkbox]')];
}

function button(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === name);
}

describe("CarryoverDialog", () => {
  it("renders nothing while closed", async () => {
    const calls = mockFetch({ [`GET ${LIST_URL}`]: listing });
    await renderDialog({ open: false });
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("lists last term's open epics, all checked, with their sprints and open counts", async () => {
    mockFetch({ [`GET ${LIST_URL}`]: listing });
    await renderDialog();
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Bring over unfinished epics");
    expect(dialog.textContent).toContain("Search");
    expect(dialog.textContent).toContain("26S Sprints 3 – 7 · 2 open stories · 5 open tasks");
    expect(dialog.textContent).toContain("26S Sprint 9 · 1 open story · 1 open task");
    const [a, b, rest] = boxes();
    expect([a!.checked, b!.checked, rest!.checked]).toEqual([true, true, false]);
    expect(rest!.closest("label")!.textContent).toContain("Archive the rest");
  });

  it("posts the checked epics and archiveRest, then closes", async () => {
    const calls = mockFetch({ [`GET ${LIST_URL}`]: listing, [`POST ${LIST_URL}`]: { ok: true, moved: 1, archived: 1 } });
    const { onClose } = await renderDialog();
    const [, second, rest] = boxes();
    await click(second!);
    await click(rest!);
    await click(button("Bring over")!);
    expect(calls.filter((c) => c.method === "POST")).toEqual([
      { url: LIST_URL, method: "POST", body: { epicIds: ["e1"], archiveRest: true } },
    ]);
    expect(onClose).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Brought over 1 epic and archived 1.");
  });

  it("says only how many were archived when none are brought over", async () => {
    mockFetch({ [`GET ${LIST_URL}`]: listing, [`POST ${LIST_URL}`]: { ok: true, moved: 0, archived: 2 } });
    await renderDialog();
    const [a, b, rest] = boxes();
    await click(a!);
    await click(b!);
    await click(rest!);
    await click(button("Bring over")!);
    expect(document.body.textContent).toContain("Archived 2 epics.");
    expect(document.body.textContent).not.toContain("Brought over 0");
  });

  it("disables Bring over when nothing is checked and nothing would be archived", async () => {
    mockFetch({ [`GET ${LIST_URL}`]: listing });
    await renderDialog();
    const [a, b] = boxes();
    await click(a!);
    await click(b!);
    expect(button("Bring over")!.disabled).toBe(true);
  });

  it("shows the empty state when nothing is left to bring over", async () => {
    mockFetch({ [`GET ${LIST_URL}`]: { sourceTerm: null, targetTerm: "26F", epics: [] } });
    await renderDialog();
    expect(document.body.textContent).toContain("Nothing to bring over");
    expect(button("Bring over")).toBeUndefined();
  });

  it("keeps the dialog open and shows the server error when the move fails", async () => {
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return { ok: false, status: 400, json: async () => ({ error: "Choose epics from the list to bring over." }) } as Response;
      return { ok: true, status: 200, json: async () => listing } as Response;
    });
    vi.stubGlobal("fetch", fetchFn);
    const { onClose } = await renderDialog();
    await click(button("Bring over")!);
    expect(onClose).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Choose epics from the list to bring over.");
  });
});

describe("labels", () => {
  it("formats sprint ranges", () => {
    expect(sprintsLabel({ startSprint: 2, endSprint: 4 })).toBe("Sprints 2 – 4");
    expect(sprintsLabel({ startSprint: null, endSprint: 4 })).toBe("Sprint 4");
    expect(sprintsLabel({ startSprint: null, endSprint: null })).toBeNull();
    expect(rowDetail({ id: "x", title: "t", startSprint: null, endSprint: null, openStories: 0, openTasks: 0 }, null)).toBe(
      "0 open stories · 0 open tasks",
    );
  });

  it("detects dated epics in a term", () => {
    const term = { code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-11-20T00:00:00.000Z" };
    expect(termHasDatedEpics([{ startsAt: null, endsAt: null }], term)).toBe(false);
    expect(termHasDatedEpics([{ startsAt: "2026-05-01T00:00:00.000Z", endsAt: "2026-06-01T00:00:00.000Z" }], term)).toBe(false);
    expect(termHasDatedEpics([{ startsAt: null, endsAt: "2026-10-01T00:00:00.000Z" }], term)).toBe(true);
    expect(termHasDatedEpics([{ startsAt: "2026-08-01T00:00:00.000Z", endsAt: "2026-09-20T00:00:00.000Z" }], term)).toBe(true);
    expect(termHasDatedEpics([], null)).toBe(false);
  });
});

describe("timeline toolbar entry", () => {
  const terms = [
    {
      code: "26F",
      startsAt: new Date(start - 30 * DAY).toISOString(),
      endsAt: new Date(start + 40 * DAY).toISOString(),
    },
  ];
  const oldEpic = {
    id: "e9",
    title: "Old",
    startsAt: new Date(start - 200 * DAY).toISOString(),
    endsAt: new Date(start - 150 * DAY).toISOString(),
    stories: [],
    tasks: [],
  };
  const menuItem = () =>
    [...document.querySelectorAll("[role=menuitem]")].find((el) => el.textContent === "Bring over unfinished epics");
  const moreButton = () =>
    document.querySelector<HTMLButtonElement>('[data-timeline-controls] button[aria-label="Actions for the timeline"]');

  async function show(opts: { flag?: boolean; canEdit?: boolean; kind?: "Standard" | "CoreBoard"; epics?: unknown[] }) {
    mockFetch({ [`GET ${LIST_URL}`]: listing });
    await renderTab({
      url: "/?view=timeline",
      kind: opts.kind,
      canEdit: opts.canEdit,
      data: boardData(opts.kind),
      flags: { "epic-story-management": opts.flag ?? true },
      timeline: { epics: (opts.epics ?? [oldEpic]) as never, terms },
    });
  }

  it("opens the dialog from the overflow menu when this term has no dated epics", async () => {
    await show({});
    await click(moreButton());
    await click(menuItem()!);
    await flush();
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("Bring over unfinished epics");
  });

  it("is hidden with the flag off, without edit access, on boards without epics, or once the term has dated epics", async () => {
    await show({ flag: false });
    expect(moreButton()).toBeNull();
    cleanupHarness();
    await show({ canEdit: false });
    expect(moreButton()).toBeNull();
    cleanupHarness();
    await show({ kind: "CoreBoard" });
    expect(moreButton()).toBeNull();
    cleanupHarness();
    await show({ epics: [{ ...oldEpic, startsAt: terms[0]!.startsAt, endsAt: terms[0]!.endsAt }] });
    expect(moreButton()).toBeNull();
  });
});

describe("carryoverToast", () => {
  it("names what moved and what was archived", () => {
    expect(carryoverToast(1, 0)).toBe("Brought over 1 epic.");
    expect(carryoverToast(3, 0)).toBe("Brought over 3 epics.");
    expect(carryoverToast(2, 1)).toBe("Brought over 2 epics and archived 1.");
    expect(carryoverToast(0, 1)).toBe("Archived 1 epic.");
    expect(carryoverToast(0, 4)).toBe("Archived 4 epics.");
  });
});
