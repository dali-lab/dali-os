// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import type { BoardKind } from "../../types";
import { boardData, cleanup, click, defaultOptions, flush, mockFetch, q, render, setValue, task } from "../../__tests__/harness";
import { DISPLAY_STORAGE_PREFIX, defaultDisplayPrefs } from "../../state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ON = { "epic-story-management": true };

const options = {
  ...defaultOptions,
  epics: [
    { id: "e1", title: "Accounts", termIds: [] },
    { id: "e2", title: "Shipped", termIds: [] },
    { id: "e3", title: "Old", termIds: [], archived: true },
  ],
  stories: [
    { id: "s1", title: "Login story", epicId: "e1", priority: "Must", owner: { id: "u9", name: "Grace Hopper", image: null } },
    { id: "s2", title: "Logout story", epicId: "e1", priority: null, owner: null },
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

function storePrefs(listMode: "tasks" | "plan", collapsedEpics: Record<string, boolean> = {}) {
  window.localStorage.setItem(
    `${DISPLAY_STORAGE_PREFIX}p1`,
    JSON.stringify({ ...defaultDisplayPrefs("Standard"), listMode, collapsedEpics }),
  );
}

async function mountPlan(opts: { canEdit?: boolean; kind?: BoardKind; query?: string } = {}) {
  storePrefs("plan");
  return render({ url: `/?view=list${opts.query ?? ""}`, options, tasks, data: data(opts.kind), canEdit: opts.canEdit, flags: ON });
}

const rowTitles = (kind: string) =>
  [...document.querySelectorAll(`tr[data-row="${kind}"] td:first-child`)].map((td) => td.textContent?.trim());

function displayFilterLabel() {
  return [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Filter"))?.getAttribute("aria-label");
}

function displayButton() {
  return [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Display"));
}

async function submitName(label: string, value: string) {
  const el = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim() === label);
  const input = (el?.htmlFor ? document.getElementById(el.htmlFor) : el?.querySelector("input")) as HTMLInputElement | null;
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
  it("offers Plan in the Display menu and switches the list to it", async () => {
    await render({ url: "/?view=list", options, tasks, data: data(), flags: ON });
    expect(displayButton()?.textContent).toBe("Display");
    await click(displayButton()!);
    const plan = [...document.querySelectorAll('[role="radio"]')].find((r) => r.textContent === "Plan");
    expect(plan).toBeTruthy();
    await click(plan!);
    expect(q('[data-list-mode="plan"]')).toBeTruthy();
    expect(displayButton()?.textContent).toBe("Display · Plan");
    expect(JSON.parse(window.localStorage.getItem(`${DISPLAY_STORAGE_PREFIX}p1`)!).listMode).toBe("plan");
  });

  it("has no Plan option and shows the task list when the flag is off", async () => {
    storePrefs("plan");
    await render({ url: "/?view=list", options, tasks, data: data(), flags: {} });
    expect(q('[data-list-mode="plan"]')).toBeNull();
    expect(displayButton()?.textContent).toBe("Display");
    await click(displayButton()!);
    expect(q('[aria-label="List mode"]')).toBeNull();
  });

  it.each(["CoreBoard", "EducationBoard", "AlumniOutreach"] as const)("has no Plan option on the %s", async (kind) => {
    window.localStorage.setItem(
      `${DISPLAY_STORAGE_PREFIX}p1`,
      JSON.stringify({ ...defaultDisplayPrefs(kind), listMode: "plan" }),
    );
    await render({ url: "/?view=list", options, tasks, data: data(kind), kind, flags: ON });
    expect(q('[data-list-mode="plan"]')).toBeNull();
    const display = displayButton();
    if (display) {
      expect(display.textContent).toBe("Display");
      await click(display);
      expect(q('[aria-label="List mode"]')).toBeNull();
    }
  });

  it("renders open epics with their stories, columns and derived owners", async () => {
    await mountPlan();
    const headers = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(headers).toEqual(["Epic or story", "Priority", "Status", "Sprints", "Tasks done", "Owner"]);
    expect(rowTitles("epic")).toEqual(["Accounts", "Shipped"]);
    expect(rowTitles("story")).toEqual(["Login story", "Logout story", "Nobody story"]);
    expect(document.body.textContent).not.toContain("Archived story");
    expect(document.body.textContent).not.toContain("Old");

    const cells = (id: string) => [...q(`tr[data-story-id="${id}"]`)!.querySelectorAll("td")].map((td) => td.textContent);
    expect(cells("s1")[1]).toBe("Must");
    expect(cells("s1")[5]).toBe("Grace H.");
    expect(q('tr[data-story-id="s1"] [data-derived]')).toBeNull();
    expect(cells("s2")[5]).toBe("Ada L., Alan T.");
    expect(q('tr[data-story-id="s2"] [data-derived]')).toBeTruthy();
    expect(cells("s3")[5]).toBe("No owner");

    const epic = [...q('tr[data-epic-id="e1"]')!.querySelectorAll("td")].map((td) => td.textContent);
    expect(epic[1]).toBe("");
    expect(epic[2]).toBe("In progress");
    expect(epic[4]).toBe("2/4");
    expect(q('tr[data-row="loose"]')?.textContent).toContain("Not in a story · 2 tasks");
    expect(q('tr[data-row="loose"]')?.textContent).toContain("1/2");
  });

  it("starts done epics collapsed and remembers a toggle", async () => {
    await mountPlan();
    expect(document.body.textContent).not.toContain("Done story");
    await click(q('[aria-label="Expand Shipped"]'));
    expect(rowTitles("story")).toContain("Done story");
    expect(JSON.parse(window.localStorage.getItem(`${DISPLAY_STORAGE_PREFIX}p1`)!).collapsedEpics).toEqual({ e2: false });
    await click(q('[aria-label="Collapse Accounts"]'));
    expect(rowTitles("story")).toEqual(["Done story"]);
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

  it("shows an empty state when the project has no epics", async () => {
    storePrefs("plan");
    await render({ url: "/?view=list", options: { ...options, epics: [], stories: [] }, tasks: [], data: data(), flags: ON });
    expect(q('[data-testid="plan-empty"]')?.textContent).toContain("No epics yet");
  });

  it("links Not in a story to the task list filtered to that epic's tasks with no story", async () => {
    const { router } = await mountPlan();
    await click(q('tr[data-row="loose"] button'));
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("epic")).toBe("e1");
    expect(params.get("story")).toBe("none");
    expect(params.get("sprint")).toBe("all");
    expect(q('[data-list-mode="plan"]')).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(`${DISPLAY_STORAGE_PREFIX}p1`)!).listMode).toBe("tasks");
    expect(document.querySelectorAll('[data-view="list"] tbody tr')).toHaveLength(2);
    expect(displayFilterLabel()).toBe("Filter, 2 active");
  });

  it("offers the epic filter and No story in the Filter button, and clears them", async () => {
    await render({ url: "/?view=list&epic=e1&story=none", options, tasks, data: data(), flags: ON });
    await click(q('[aria-label="Filter, 2 active"]'));
    expect(q('[aria-label="Epic"]')?.textContent).toContain("Accounts");
    expect(q('[aria-label="Story"]')?.textContent).toContain("No story");
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Clear")!);
    expect(q('[aria-label="Filter"]')).toBeTruthy();
  });

  it("has no epic filter in the Filter button with the flag off", async () => {
    await render({ url: "/?view=list", options, tasks, data: data(), flags: {} });
    await click(q('[aria-label="Filter"]'));
    expect(q('[aria-label="Epic"]')).toBeNull();
  });

  it("rolls up only filtered tasks and hides epics and stories with none", async () => {
    await mountPlan({ query: "&owner=u1" });
    expect(rowTitles("epic")).toEqual(["Accounts"]);
    expect(rowTitles("story")).toEqual(["Logout story"]);
    expect(q('tr[data-row="loose"]')).toBeNull();
    expect(q('tr[data-story-id="s2"]')?.textContent).toContain("Ada L., Alan T.");
    expect(q('tr[data-epic-id="e1"]')?.textContent).toContain("0/1");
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
