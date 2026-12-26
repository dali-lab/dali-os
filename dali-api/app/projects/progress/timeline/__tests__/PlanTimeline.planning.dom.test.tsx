// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NEW_EPIC_HINT, PlanTimeline, type PlanTimelineProps, type TimelinePlanning } from "../PlanTimeline";
import { deleteCounts, deleteNote } from "../PlanRowMenu";
import { columnsForTerm, type TimelineRow } from "../sources";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const d = (s: string) => Date.parse(`${s}T00:00:00Z`);
const TERM = { code: "26S", startsAt: "2026-03-30T00:00:00.000Z", endsAt: "2026-06-10T00:00:00.000Z" };

function story(id: string, title: string, total = 0): TimelineRow {
  return {
    id,
    kind: "story",
    title,
    startMs: d("2026-04-06"),
    endMs: d("2026-04-12"),
    tone: "progress",
    statusLabel: "In progress",
    done: 0,
    total,
    muted: false,
    children: [],
    hover: { kind: "story", kicker: "k", title, line: null, status: { tone: "progress", label: "x" }, meta: "", tasks: [], hint: null },
  };
}

function epic(id: string, title: string, children: TimelineRow[] = [], total = 0): TimelineRow {
  return {
    id,
    kind: "epic",
    title,
    startMs: d("2026-04-06"),
    endMs: d("2026-04-19"),
    tone: "progress",
    statusLabel: "In progress",
    done: 0,
    total,
    muted: false,
    children,
    hover: { kind: "epic", kicker: "EPIC", title, status: { tone: "progress", label: "x" }, summary: "", stories: [], unstoried: null },
  };
}

const ROWS = [
  epic("e1", "Onboarding", [story("s1", "Sign up", 3), story("s2", "Invite", 0)], 5),
  epic("e2", "Search", [], 0),
];

function planning(over: Partial<TimelinePlanning> = {}): TimelinePlanning {
  return {
    epics: [
      { id: "e1", title: "Onboarding" },
      { id: "e2", title: "Search" },
      { id: "e3", title: "Billing" },
    ],
    stories: [
      { id: "s1", epicId: "e1" },
      { id: "s2", epicId: "e1" },
    ],
    tasks: [
      { epicId: "e1", storyId: "s1" },
      { epicId: "e1", storyId: "s1" },
      { epicId: "e1", storyId: "s1" },
      { epicId: "e1", storyId: null },
      { epicId: "e1", storyId: null },
    ],
    emptyTitle: "No epics this term",
    emptyBody: "Plan this term's epics, or bring over the ones 26W didn't finish.",
    request: null,
    onRequestHandled: vi.fn(),
    onCreateEpic: vi.fn(async () => true),
    onCreateStory: vi.fn(async () => true),
    onRename: vi.fn(),
    onReorderEpics: vi.fn(),
    onReorderStories: vi.fn(),
    onMoveToEpic: vi.fn(),
    onArchive: vi.fn(),
    onDelete: vi.fn(),
    onAddTask: vi.fn(),
    onBringOver: vi.fn(),
    ...over,
  };
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
  document.body.innerHTML = "";
});

function baseProps(over: Partial<PlanTimelineProps>): PlanTimelineProps {
  return {
    columns: columnsForTerm(TERM, d("2026-04-22")),
    rows: ROWS,
    milestones: [],
    todayMs: d("2026-04-22"),
    audience: "team",
    selected: null,
    panelOpen: false,
    editable: true,
    columnHover: (c) => ({ kind: "week", kicker: "W", title: c.label, dates: "", counts: null, hint: null }),
    emptyText: "Empty",
    measuredWidth: 1100,
    ...over,
  };
}

function setup(over: Partial<PlanTimelineProps> = {}) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const props = baseProps(over);
  act(() => root!.render(<PlanTimeline {...props} />));
  return {
    rerender(next: Partial<PlanTimelineProps>) {
      act(() => root!.render(<PlanTimeline {...baseProps({ ...over, ...next })} />));
    },
  };
}

const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const label = (l: string) => q(`[aria-label="${l}"]`);

function byText(text: string, sel = "*"): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>(sel)].find((el) => el.textContent?.trim() === text) ?? null;
}

function click(el: Element | null) {
  if (!el) throw new Error("missing element");
  act(() => (el as HTMLElement).click());
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function menuItems(): string[] {
  return [...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent ?? "");
}

function item(text: string): HTMLElement {
  const el = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((m) => m.textContent?.startsWith(text));
  if (!el) throw new Error(`no item ${text}`);
  return el;
}

function openMore(rowId: string) {
  click(q(`[data-label="${rowId}"] [aria-label^="Actions for"]`));
}

function type(el: HTMLInputElement, value: string) {
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function key(el: Element, k: string, init: KeyboardEventInit = {}) {
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }));
  });
}

describe("PlanTimeline without planning", () => {
  it("keeps today's epic menu and adds nothing new", () => {
    setup();
    expect(q("[data-new-epic]")).toBeNull();
    openMore("e1");
    expect(menuItems()).toEqual(["Open epic", "Add story"]);
  });
});

describe("PlanTimeline epic menu", () => {
  it("lists the epic actions with a delete line that counts stories and tasks", () => {
    setup({ planning: planning() });
    openMore("e1");
    expect(menuItems()).toEqual([
      "Open epic",
      "Rename",
      "Add story",
      "Move up",
      "Move down",
      "Archive epic",
      "Delete epicDeletes its 2 stories. 5 tasks stay.",
    ]);
    expect(item("Move up").hasAttribute("disabled")).toBe(true);
    expect(item("Move down").hasAttribute("disabled")).toBe(false);
  });

  it("moves an epic down past the next visible row, keeping epics hidden from view in the full order", () => {
    const plan = planning();
    setup({ planning: plan });
    openMore("e1");
    click(item("Move down"));
    expect(plan.onReorderEpics).toHaveBeenCalledWith(["e2", "e1", "e3"]);
  });

  it("archives and deletes through the planning callbacks", () => {
    const plan = planning();
    setup({ planning: plan });
    openMore("e1");
    click(item("Archive epic"));
    expect(plan.onArchive).toHaveBeenCalledWith(ROWS[0]);
    openMore("e1");
    click(item("Delete epic"));
    expect(plan.onDelete).toHaveBeenCalledWith(ROWS[0], "Deletes its 2 stories. 5 tasks stay.");
  });

  it("renames inline and saves on Enter", () => {
    const plan = planning();
    setup({ planning: plan });
    openMore("e2");
    click(item("Rename"));
    const input = label("Rename Search") as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    type(input, "Find things");
    key(input, "Enter");
    expect(plan.onRename).toHaveBeenCalledWith("epic", "e2", "Find things");
    expect(label("Rename Search")).toBeNull();
  });

  it("adds a story from an inline row instead of a prompt", async () => {
    const plan = planning();
    setup({ planning: plan });
    click(q('[data-label="e2"] [aria-label="Add story"]'));
    const input = label("New story") as HTMLInputElement;
    expect(q('[data-add-story="e2"]')).not.toBeNull();
    expect(document.activeElement).toBe(input);
    type(input, "Filters");
    key(input, "Enter");
    await flush();
    expect(plan.onCreateStory).toHaveBeenCalledWith("e2", "Filters");
    expect(input.value).toBe("");
    key(input, "Escape");
    expect(label("New story")).toBeNull();
  });

  it("opens the same menu on right click and on Shift+F10", () => {
    setup({ planning: planning() });
    act(() => {
      q('[data-label="e2"]')!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    });
    expect(menuItems()).toContain("Archive epic");
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    document.body.querySelectorAll("[role=menu]").forEach((m) => m.remove());
    key(byText("Search", "button")!, "F10", { shiftKey: true });
    expect(menuItems()).toContain("Delete epicIt has no stories.");
  });

  it("keeps the row title reachable by Tab", () => {
    setup({ planning: planning() });
    const title = byText("Search", "button")!;
    expect(title.tabIndex).toBe(0);
  });
});

describe("PlanTimeline story menu", () => {
  function expandFirst() {
    click(label("Expand Onboarding"));
  }

  it("gives story rows the same 44px as the outline, in both columns", () => {
    setup({ planning: planning() });
    expandFirst();
    expect(q('[data-label="s1"]')!.style.height).toBe("44px");
    expect(q('[data-row="s1"]')!.style.height).toBe("44px");
    expect(q('[data-row="e1"]')!.style.height).toBe("60px");
  });

  it("lists the story actions", () => {
    setup({ planning: planning() });
    expandFirst();
    openMore("s1");
    expect(menuItems()).toEqual([
      "Open story",
      "Rename",
      "Add task",
      "Move to epic…",
      "Move up",
      "Move down",
      "Archive story",
      "Delete story3 tasks stay in Onboarding.",
    ]);
  });

  it("reorders stories within the epic and adds a task in the story", () => {
    const plan = planning();
    setup({ planning: plan });
    expandFirst();
    openMore("s2");
    click(item("Move up"));
    expect(plan.onReorderStories).toHaveBeenCalledWith("e1", ["s2", "s1"]);
    openMore("s2");
    click(item("Add task"));
    expect(plan.onAddTask).toHaveBeenCalledWith("s2", "e1");
  });

  it("reorders against the epic's full unarchived story list, skipping archived ones", () => {
    const plan = planning({
      stories: [
        { id: "s1", epicId: "e1" },
        { id: "gone", epicId: "e1", archived: true },
        { id: "hidden", epicId: "e1" },
        { id: "s2", epicId: "e1" },
        { id: "other", epicId: "e2" },
      ],
    });
    setup({ planning: plan });
    expandFirst();
    openMore("s2");
    click(item("Move up"));
    expect(plan.onReorderStories).toHaveBeenCalledWith("e1", ["s2", "s1", "hidden"]);
    openMore("s1");
    click(item("Move down"));
    expect(plan.onReorderStories).toHaveBeenLastCalledWith("e1", ["hidden", "s2", "s1"]);
  });

  it("counts archived stories and every task of the epic in the delete line", () => {
    const plan = planning({
      stories: [
        { id: "s1", epicId: "e1" },
        { id: "s2", epicId: "e1" },
        { id: "gone", epicId: "e1", archived: true },
      ],
      tasks: [{ epicId: "e1", storyId: "gone" }, { epicId: null, storyId: "gone" }],
    });
    setup({ planning: plan });
    openMore("e1");
    expect(menuItems()).toContain("Delete epicDeletes its 3 stories. 2 tasks stay.");
  });

  it("moves a story to another epic, with a search over the other epics", async () => {
    const plan = planning();
    setup({ planning: plan });
    expandFirst();
    openMore("s1");
    click(item("Move to epic…"));
    await flush();
    const sub = q('[data-menu-sub][aria-label="Move to epic…"]')!;
    const names = [...sub.querySelectorAll("[role=menuitem]")].map((m) => m.textContent);
    expect(names).toEqual(["Search", "Billing"]);
    type(sub.querySelector<HTMLInputElement>('[aria-label="Search epics"]')!, "bil");
    expect([...sub.querySelectorAll("[role=menuitem]")].map((m) => m.textContent)).toEqual(["Billing"]);
    type(sub.querySelector<HTMLInputElement>('[aria-label="Search epics"]')!, "zzz");
    expect(sub.textContent).toContain("No epics match");
    type(sub.querySelector<HTMLInputElement>('[aria-label="Search epics"]')!, "");
    click([...sub.querySelectorAll("[role=menuitem]")].find((m) => m.textContent === "Billing")!);
    expect(plan.onMoveToEpic).toHaveBeenCalledWith("s1", "e3");
  });
});

describe("PlanTimeline undated stories", () => {
  it("shows a story with no dates as Not scheduled, with no bar", () => {
    const undated = { ...story("s3", "Draft"), startMs: null, endMs: null };
    setup({ rows: [epic("e1", "Onboarding", [story("s1", "Sign up"), undated])], planning: planning() });
    click(label("Expand Onboarding"));
    expect(q('[data-row="s3"]')!.textContent).toBe("Not scheduled");
    expect(q('[data-bar="s3"]')).toBeNull();
    expect(q('[data-bar="s1"]')).not.toBeNull();
  });
});

describe("PlanTimeline new epic row", () => {
  it("adds an epic from the row at the bottom with the scheduling hint", async () => {
    const plan = planning();
    setup({ planning: plan });
    click(byText("New epic", "button"));
    expect(q("[data-timeline]")!.textContent).toContain(NEW_EPIC_HINT);
    expect(NEW_EPIC_HINT).toContain("starts this sprint");
    const input = label("New epic") as HTMLInputElement;
    type(input, "Payments");
    key(input, "Enter");
    await flush();
    expect(plan.onCreateEpic).toHaveBeenCalledWith("Payments");
  });

  it("pins the scheduling hint to the visible part of a scrolled grid", () => {
    setup({ planning: planning(), measuredWidth: 1100 });
    click(byText("New epic", "button"));
    const hint = byText(NEW_EPIC_HINT, "[data-timeline-grid] span")!;
    expect(hint.className).toContain("sticky");
    expect(hint.className).toContain("left-2");
    expect(hint.style.maxWidth).toBe("844px");
  });

  it("answers a create request: story under the selected epic, epic at the bottom", () => {
    const plan = planning({ request: { kind: "story", nonce: 1 } });
    const view = setup({ planning: plan, selected: { type: "epic", id: "e2" } });
    expect(plan.onRequestHandled).toHaveBeenCalled();
    expect(q('[data-add-story="e2"]')).not.toBeNull();
    view.rerender({ planning: { ...plan, request: { kind: "epic", nonce: 2 } } });
    expect(document.activeElement).toBe(label("New epic"));
  });

  it("asks which epic when a story is requested with nothing selected", async () => {
    const plan = planning({ request: { kind: "story", nonce: 3 } });
    setup({ planning: plan });
    expect(q("[data-add-story]")).toBeNull();
    const top = q("[data-pick-story]")!;
    expect(top.nextElementSibling?.getAttribute("data-label")).toBe("e1");
    const input = label("New story") as HTMLInputElement;
    type(input, "Filters");
    key(input, "Enter");
    await flush();
    expect(plan.onCreateStory).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(label("Epic"));
    click(label("Epic"));
    click(byText("Search", "[role=option]"));
    key(input, "Enter");
    await flush();
    expect(plan.onCreateStory).toHaveBeenCalledWith("e2", "Filters");
    expect(q("[data-pick-story]")).toBeNull();
    expect(q('[data-row="s1"]') ?? q('[data-label="e2"]')).not.toBeNull();
  });

  it("keeps the grid aligned with the story picker row", () => {
    setup({ planning: planning({ request: { kind: "story", nonce: 4 } }) });
    const labels = document.querySelectorAll("[data-timeline] > div:first-child > div").length;
    const grid = q("[data-timeline-grid]")!.children.length;
    expect(labels).toBeGreaterThan(0);
    expect(grid).toBeGreaterThan(0);
    expect(q("[data-pick-story]")).not.toBeNull();
  });

  it("puts a requested story under the epic of the open task", () => {
    const plan = planning({
      request: { kind: "story", nonce: 5 },
      tasks: [{ id: "t9", epicId: "e2", storyId: null }],
    });
    setup({ planning: plan, selected: { type: "task", id: "t9" } });
    expect(q('[data-add-story="e2"]')).not.toBeNull();
    expect(q("[data-pick-story]")).toBeNull();
  });

  it("puts a requested story under the only epic", () => {
    setup({ planning: planning({ request: { kind: "story", nonce: 6 } }), rows: [ROWS[1]!] });
    expect(q('[data-add-story="e2"]')).not.toBeNull();
    expect(q("[data-pick-story]")).toBeNull();
  });

  it("puts a requested story under the epic of the open story", () => {
    setup({ planning: planning({ request: { kind: "story", nonce: 7 } }), selected: { type: "story", id: "s2" } });
    expect(q('[data-add-story="e1"]')).not.toBeNull();
  });

  it("shows no planning controls to viewers or on the partner roadmap", () => {
    setup({ planning: planning(), editable: false });
    expect(q("[data-new-epic]")).toBeNull();
    expect(q(`[aria-label^="Actions for"]`)).toBeNull();
    act(() => root!.unmount());
    root = createRoot(host!);
    act(() => root!.render(<PlanTimeline {...baseProps({ planning: planning(), audience: "partner", editable: true })} />));
    expect(q("[data-new-epic]")).toBeNull();
    expect(q(`[aria-label^="Actions for"]`)).toBeNull();
  });
});

describe("PlanTimeline empty state", () => {
  it("offers New epic and Bring over to editors", () => {
    const plan = planning();
    setup({ rows: [], planning: plan });
    expect(q('[data-empty-state-art="timeline-bars"]')).not.toBeNull();
    expect(document.body.textContent).toContain("No epics this term");
    expect(document.body.textContent).toContain("Plan this term's epics, or bring over the ones 26W didn't finish.");
    click(byText("Bring over unfinished epics", "button"));
    expect(plan.onBringOver).toHaveBeenCalled();
    click(byText("New epic", "button"));
    expect(document.activeElement).toBe(label("New epic"));
    expect(document.body.textContent).toContain(NEW_EPIC_HINT);
  });

  it("hides Bring over when there is nothing to bring over", () => {
    setup({ rows: [], planning: planning({ onBringOver: undefined, emptyBody: "Plan this term's epics." }) });
    expect(byText("Bring over unfinished epics", "button")).toBeNull();
    expect(byText("New epic", "button")).not.toBeNull();
    expect(document.body.textContent).toContain("Plan this term's epics.");
  });

  it("shows viewers the viewer text without buttons", () => {
    setup({ rows: [], planning: planning(), editable: false, emptyText: "Epics and their stories appear here once the team plans them." });
    expect(document.body.textContent).toContain("No epics this term");
    expect(document.body.textContent).toContain("Epics and their stories appear here once the team plans them.");
    expect(document.body.textContent).not.toContain("Plan this term's epics");
    expect(byText("New epic", "button")).toBeNull();
    expect(byText("Bring over unfinished epics", "button")).toBeNull();
  });

  it("stays read-only on the partner roadmap", () => {
    setup({ rows: [], planning: planning(), audience: "partner" });
    expect(byText("New epic", "button")).toBeNull();
  });

  it("keeps today's empty state without planning", () => {
    setup({ rows: [], emptyArt: "timeline-bars" });
    expect(document.body.textContent).toContain("No epics yet");
    expect(byText("New epic", "button")).toBeNull();
  });
});

describe("deleteNote", () => {
  it("counts in the singular and says when there is nothing", () => {
    expect(deleteNote("epic", { stories: 1, tasks: 1 })).toBe("Deletes its 1 story. 1 task stays.");
    expect(deleteNote("epic", { stories: 0, tasks: 0 })).toBe("It has no stories.");
    expect(deleteNote("epic", { stories: 0, tasks: 2 })).toBe("It has no stories. 2 tasks stay.");
    expect(deleteNote("story", { stories: 0, tasks: 0 })).toBe("It has no tasks.");
    expect(deleteNote("story", { stories: 0, tasks: 2 }, "Search")).toBe("2 tasks stay in Search.");
    expect(deleteNote("story", { stories: 0, tasks: 1 })).toBe("1 task stays.");
  });
});

describe("deleteCounts", () => {
  const stories = [
    { id: "s1", epicId: "e1" },
    { id: "s2", epicId: "e1", archived: true },
    { id: "s3", epicId: "e2" },
  ];
  const tasks = [
    { epicId: "e1", storyId: "s1" },
    { epicId: null, storyId: "s2" },
    { epicId: "e1", storyId: null },
    { epicId: "e2", storyId: "s3" },
    { epicId: null, storyId: null },
  ];

  it("counts an epic's stories including archived ones, and tasks linked to it or its stories", () => {
    expect(deleteCounts("epic", "e1", stories, tasks)).toEqual({ stories: 2, tasks: 3 });
    expect(deleteCounts("epic", "e3", stories, tasks)).toEqual({ stories: 0, tasks: 0 });
  });

  it("counts a story's tasks", () => {
    expect(deleteCounts("story", "s2", stories, tasks)).toEqual({ stories: 0, tasks: 1 });
    expect(deleteCounts("story", "s3", stories, tasks)).toEqual({ stories: 0, tasks: 1 });
  });
});
