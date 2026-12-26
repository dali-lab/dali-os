// @vitest-environment jsdom
import { appliedFilters, clearFilters, filterColumns, filterOptions, openFilter } from "~/components/__tests__/filter-bar-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import type { BoardKind } from "../../types";
import { DAY, boardData, cleanup, click, defaultOptions, flush, mockFetch, q, render, setValue, start, task } from "../../__tests__/harness";
import { DISPLAY_STORAGE_PREFIX, defaultDisplayPrefs } from "../../state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ON = { "epic-story-management": true };

const options = {
  ...defaultOptions,
  owners: [],
  epics: [
    { id: "e1", title: "Accounts", termIds: [], owner: { id: "u9", name: "Grace Hopper", image: null } },
    { id: "e2", title: "Shipped", termIds: [], startsAt: new Date(start).toISOString(), endsAt: new Date(start + 9 * DAY).toISOString() },
    { id: "e3", title: "Old", termIds: [], archived: true },
  ],
  stories: [
    { id: "s1", title: "Login story", epicId: "e1", owner: { id: "u9", name: "Grace Hopper", image: null } },
    { id: "s2", title: "Logout story", epicId: "e1", owner: null },
    { id: "s3", title: "Nobody story", epicId: "e1" },
    { id: "s4", title: "Archived story", epicId: "e1", archived: true },
    { id: "s5", title: "Done story", epicId: "e2" },
  ],
} as unknown as TaskBoardOptions;

const tasks = [
  task({ id: "t1", storyId: "s1", epicId: "e1", status: "Done" }),
  task({ id: "t2", storyId: "s2", epicId: "e1", assignees: [{ id: "u1", name: "Ada Lovelace" }, { id: "u2", name: "Alan Turing" }] }),
  task({ id: "t3", epicId: "e1", status: "Done" }),
  task({ id: "t4", epicId: "e1" }),
  task({ id: "t5", storyId: "s4", epicId: "e1" }),
];

function data(kind: BoardKind = "Standard") {
  const d = boardData(kind);
  return {
    ...d,
    rollups: {
      stories: {},
      epics: {
        e1: { computed: "InProgress" as const, override: null, effective: "InProgress" as const },
        e2: { computed: "Done" as const, override: null, effective: "Done" as const },
      },
    },
  };
}

function storePrefs(collapsedEpics: Record<string, boolean> = {}, extra: Record<string, unknown> = {}) {
  window.localStorage.setItem(
    `${DISPLAY_STORAGE_PREFIX}p1`,
    JSON.stringify({ ...defaultDisplayPrefs("Standard"), collapsedEpics, ...extra }),
  );
}

const stored = () => JSON.parse(window.localStorage.getItem(`${DISPLAY_STORAGE_PREFIX}p1`)!);

async function mountPlan(opts: { canEdit?: boolean; kind?: BoardKind; query?: string; showArchived?: boolean } = {}) {
  storePrefs({}, { showArchived: opts.showArchived ?? false });
  return render({ url: `/?view=outline${opts.query ?? ""}`, options, tasks, data: data(opts.kind), canEdit: opts.canEdit, flags: ON });
}

const rowTitles = (kind: string) =>
  [...document.querySelectorAll(`tr[data-row="${kind}"] td:first-child`)].map((td) => td.textContent?.trim());

function displayButton() {
  return [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Display"));
}

async function submitName(label: string, value: string) {
  const input = q<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (!input) throw new Error(`no input ${label}`);
  await act(async () => {
    input.focus();
    setValue(input, value);
  });
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await flush();
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("Plan list mode", () => {
  it("opens Outline from the Plan layout switch and remembers it", async () => {
    await render({ url: "/?view=timeline", options, tasks, data: data(), flags: ON });
    await click(q('[aria-label="Layout"] [role="radio"]:nth-child(2)'));
    expect(q('[data-view="outline"]')).toBeTruthy();
    expect(stored().layouts.plan).toBe("outline");
    expect(stored().listMode).toBeUndefined();
  });

  it("has no Plan option and shows the task list when the flag is off", async () => {
    storePrefs();
    await render({ url: "/?view=outline", options, tasks, data: data(), flags: {} });
    expect(q('[data-view="outline"]')).toBeNull();
    expect(q('[data-view="board"]')).toBeTruthy();
    expect(q('[aria-label="Layout"]')).toBeNull();
  });

  it.each(["CoreBoard", "EducationBoard", "AlumniOutreach"] as const)("has no Plan option on the %s", async (kind) => {
    await render({ url: "/?view=outline", options, tasks, data: data(kind), kind, flags: ON });
    expect(q('[data-view="outline"]')).toBeNull();
    expect(q('[aria-label="Progress area"]') !== null).toBe(kind === "EducationBoard");
  });

  it("indents stories past their epic's name and draws the guide line only on them", async () => {
    await mountPlan();
    const story = q('tr[data-row="story"] td')!.className;
    expect(story).toContain("first:pl-[64px]!");
    expect(story).toContain("before:w-px");
    expect(q('tr[data-row="epic"] td')!.className).not.toContain("before:w-px");
  });

  it("renders open epics with their stories, columns and derived owners", async () => {
    await mountPlan();
    const headers = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(headers).toEqual(["Epic or story", "Status", "Sprints", "Tasks done", "Owner"]);
    expect(rowTitles("epic")).toEqual(["Accounts", "Shipped"]);
    expect(rowTitles("story")).toEqual(["Login story", "Logout story", "Nobody story"]);
    expect(document.body.textContent).not.toContain("Archived story");
    expect(document.body.textContent).not.toContain("Old");

    const cells = (id: string) => [...q(`tr[data-story-id="${id}"]`)!.querySelectorAll("td")].map((td) => td.textContent);
    expect(cells("s1")[4]).toBe("Grace H.");
    expect(q('tr[data-story-id="s1"] [data-derived]')).toBeNull();
    expect(cells("s2")[4]).toBe("Ada L., Alan T.");
    expect(q('tr[data-story-id="s2"] [data-derived]')).toBeTruthy();
    expect(cells("s3")[4]).toBe("No owner");

    const epic = [...q('tr[data-epic-id="e1"]')!.querySelectorAll("td")].map((td) => td.textContent);
    expect(epic[1]).toBe("In progress");
    expect(epic[2]).toBe("Sprints 6 – 7");
    expect(epic[3]).toBe("2/4");
    expect(epic[4]).toBe("Grace H.");
    expect(cells("s1")[2]).toBe("Sprint 6");
    expect(q('tr[data-row="loose"]')?.textContent).toContain("Not in a story · 2 tasks");
    expect(q('tr[data-row="loose"]')?.textContent).toContain("1/2");

    const shipped = [...q('tr[data-epic-id="e2"]')!.querySelectorAll("td")].map((td) => td.textContent);
    expect(shipped[2]).toBe("Sprints 5 – 6");
    expect(shipped[4]).toBe("No owner");
  });

  it("starts done epics collapsed and remembers a toggle", async () => {
    await mountPlan();
    expect(document.body.textContent).not.toContain("Done story");
    await click(q('[aria-label="Expand Shipped"]'));
    expect(rowTitles("story")).toContain("Done story");
    expect(stored().collapsedEpics).toEqual({ e2: false });
    await click(q('[aria-label="Collapse Accounts"]'));
    expect(rowTitles("story")).toEqual(["Done story"]);
    expect(stored().collapsedEpics).toEqual({ e2: false, e1: true });
  });

  it("opens the story and epic panels from their rows", async () => {
    mockFetch();
    const { router } = await mountPlan();
    await click(q('tr[data-story-id="s1"] td:first-child button'));
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("story:s1");
    await click([...q('tr[data-epic-id="e1"]')!.querySelectorAll("button")].find((b) => b.textContent === "Accounts")!);
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("epic:e1");
  });

  it("adds a story to its epic", async () => {
    const calls = mockFetch();
    await mountPlan();
    const add = [...document.querySelectorAll("button")].filter((b) => b.textContent === "Add story");
    expect(add).toHaveLength(1);
    await click(add[0]!);
    await submitName("Story name in Accounts", "Reset password");
    expect(calls).toContainEqual({ url: "/api/epics/e1/stories", method: "POST", body: { title: "Reset password" } });
  });

  it("creates a new epic from the last row", async () => {
    const calls = mockFetch();
    await mountPlan();
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "New epic")!);
    await submitName("Epic name", "Payments");
    expect(calls).toContainEqual({ url: "/api/projects/p1/epics", method: "POST", body: { title: "Payments" } });
  });

  it("has no add rows without edit access", async () => {
    await mountPlan({ canEdit: false });
    expect(rowTitles("story").length).toBeGreaterThan(0);
    const labels = [...document.querySelectorAll("button")].map((b) => b.textContent);
    expect(labels).not.toContain("Add story");
    expect(labels).not.toContain("New epic");
  });

  it("shows an empty state with a New epic action when the project has no epics", async () => {
    const calls = mockFetch();
    storePrefs();
    await render({ url: "/?view=outline", options: { ...options, epics: [], stories: [] }, tasks: [], data: data(), flags: ON });
    expect(q('[data-testid="plan-empty"]')?.textContent).toContain("No epics yet");
    await click([...q('[data-testid="plan-empty"]')!.querySelectorAll("button")].find((b) => b.textContent === "New epic")!);
    await submitName("Epic name", "Payments");
    expect(calls).toContainEqual({ url: "/api/projects/p1/epics", method: "POST", body: { title: "Payments" } });
  });

  it("has no New epic action in the empty state without edit access", async () => {
    storePrefs();
    await render({ url: "/?view=outline", options: { ...options, epics: [], stories: [] }, tasks: [], data: data(), canEdit: false, flags: ON });
    expect(q('[data-testid="plan-empty"]')?.textContent).toContain("No epics yet");
    expect(q('[data-testid="plan-empty"] button')).toBeNull();
  });

  it("says no epics match when filters hide every epic, and clears the filters", async () => {
    const { router } = await mountPlan({ query: "&owner=nobody" });
    const empty = q('[data-testid="plan-empty"]');
    expect(empty?.textContent).toContain("No epics match");
    expect(empty?.textContent).not.toContain("No epics yet");
    await click([...empty!.querySelectorAll("button")].find((b) => b.textContent === "Clear filters")!);
    expect(new URLSearchParams(router.state.location.search).get("owner")).toBeNull();
    expect(rowTitles("epic")).toEqual(["Accounts", "Shipped"]);
  });

  it("closes the add row on Escape without closing the open side panel", async () => {
    mockFetch();
    storePrefs();
    const { router } = await render({ url: "/?view=outline&side=epic:e1", options, tasks, data: data(), flags: ON });
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "New epic")!);
    const input = q<HTMLInputElement>('input[aria-label="Epic name"]')!;
    const ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    await act(async () => {
      input.dispatchEvent(ev);
    });
    expect(ev.defaultPrevented).toBe(true);
    expect(q('input[aria-label="Epic name"]')).toBeNull();
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("epic:e1");
  });

  it("links Not in a story to the task list filtered to that epic's tasks with no story", async () => {
    const { router } = await mountPlan();
    await click(q('tr[data-row="loose"] button'));
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("epic")).toBe("e1");
    expect(params.get("story")).toBe("none");
    expect(params.get("sprint")).toBe("all");
    expect(q('[data-view="outline"]')).toBeNull();
    expect(params.get("view")).toBe("list");
    expect(stored().showDone).toBe(true);
    expect(document.querySelectorAll('[data-view="list"] tbody tr')).toHaveLength(2);
    expect(Object.keys(appliedFilters())).toEqual(["Epic", "Story"]);
  });

  it("lists every loose task the count promises even when done tasks were hidden", async () => {
    storePrefs({}, { showDone: false });
    const { router } = await render({ url: "/?view=outline", options, tasks, data: data(), flags: ON });
    expect(q('tr[data-row="loose"]')?.textContent).toContain("Not in a story · 2 tasks");
    await click(q('tr[data-row="loose"] button'));
    expect(new URLSearchParams(router.state.location.search).get("epic")).toBe("e1");
    expect(document.querySelectorAll('[data-view="list"] tbody tr')).toHaveLength(2);
  });

  it("offers the epic filter and No story, and clears them", async () => {
    await render({ url: "/?view=list&epic=e1&story=none", options, tasks, data: data(), flags: ON });
    expect(appliedFilters()).toEqual({ Epic: "Accounts", Story: "No story" });
    await clearFilters();
    expect(appliedFilters()).toEqual({});
  });

  it("searches the Epic filter by typing", async () => {
    await render({ url: "/?view=list&epic=e1", options, tasks, data: data(), flags: ON });
    await openFilter("Epic");
    const search = q<HTMLInputElement>("input[aria-label='Search epic']")!;
    expect(filterOptions()).toEqual(["Accounts", "Shipped"]);
    setValue(search, "ship");
    await flush();
    expect(filterOptions()).toEqual(["Shipped"]);
    expect(document.querySelector("[role=option] [class*='os-epic-edge']")).not.toBeNull();
    setValue(search, "zzz");
    await flush();
    expect(document.body.textContent).toContain("No matches");
  });

  it("has no epic filter with the flag off", async () => {
    await render({ url: "/?view=list", options, tasks, data: data(), flags: {} });
    expect(await filterColumns()).not.toContain("Epic");
  });

  it("rolls up only filtered tasks and hides epics and stories with none", async () => {
    await mountPlan({ query: "&owner=u1" });
    expect(rowTitles("epic")).toEqual(["Accounts"]);
    expect(rowTitles("story")).toEqual(["Logout story"]);
    expect(q('tr[data-row="loose"]')).toBeNull();
    expect(q('tr[data-story-id="s2"]')?.textContent).toContain("Ada L., Alan T.");
    expect(q('tr[data-epic-id="e1"]')?.textContent).toContain("0/1");
  });

  it("leaves archived stories' tasks out of the epic's count", async () => {
    await mountPlan();
    expect(q('tr[data-epic-id="e1"]')?.textContent).toContain("2/4");
  });

  it("shows archived epics and stories muted with a Restore action when Show archived is on", async () => {
    const calls = mockFetch();
    await mountPlan();
    await click(displayButton()!);
    const toggle = [...document.querySelectorAll("label")].find((l) => l.textContent?.includes("Show archived"))?.querySelector("input");
    expect(toggle).toBeTruthy();
    await click(toggle!);
    expect(stored().showArchived).toBe(true);
    expect(rowTitles("epic")).toEqual(["Accounts", "Shipped", "OldArchivedRestore"]);
    expect(q('tr[data-epic-id="e3"]')?.getAttribute("data-archived")).toBe("true");
    expect(q('tr[data-story-id="s4"]')?.textContent).toContain("Archived");
    expect(q('tr[data-story-id="s1"]')?.getAttribute("data-archived")).toBeNull();

    await click(q('[aria-label="Restore Archived story"]'));
    expect(calls).toContainEqual({ url: "/api/stories/s4", method: "POST", body: { archived: false } });
    await click(q('[aria-label="Restore Old"]'));
    expect(calls).toContainEqual({ url: "/api/epics/e3", method: "POST", body: { archived: false } });
  });

  it("has no Restore action for viewers and no archived rows by default", async () => {
    await mountPlan({ canEdit: false, showArchived: true });
    expect(q('tr[data-epic-id="e3"]')?.textContent).toContain("Archived");
    expect(q('[aria-label="Restore Old"]')).toBeNull();
    cleanup();
    window.localStorage.clear();
    await mountPlan();
    expect(q('tr[data-epic-id="e3"]')).toBeNull();
    expect(q('tr[data-story-id="s4"]')).toBeNull();
  });

  it("hides the sprint picker in Plan and shows it in the task list", async () => {
    await mountPlan();
    expect(q('[role="group"][aria-label="Sprint"]')).toBeNull();
    cleanup();
    window.localStorage.clear();
    await render({ url: "/?view=list", options, tasks, data: data(), flags: ON });
    expect(q('[role="group"][aria-label="Sprint"]')).toBeTruthy();
  });
});

describe("outline nesting", () => {
  it("sets stories, loose tasks and Add story in from their epic by the same amount", async () => {
    await mountPlan({ canEdit: true });
    const cell = (el: Element | null | undefined) => el?.closest("td")?.className ?? "";
    const addStory = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Add story");
    const nested = cell(document.querySelector('tr[data-row="story"] button, tr[data-row="story"] a'));
    expect(nested).toMatch(/first:pl-\[64px\]!/);
    expect(cell(document.querySelector('tr[data-row="loose"] button'))).toBe(nested);
    expect(cell(addStory)).toBe(nested);
    expect(cell(document.querySelector('tr[data-row="epic"] button'))).not.toContain("pl-[64px]");
  });
});
