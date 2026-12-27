// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import type { KanbanBoardProps } from "~/components/board/KanbanBoard";
import { DialogProvider } from "~/components/ui/dialog";
import { ProgressProvider } from "../../context";
import { NewTaskProvider } from "../../new-task";
import { NewTaskDialog } from "../../new-task/NewTaskDialog";
import { useBoardFilters, useDisplayPrefs, useSidePanel, useSprintSelection } from "../../hooks";
import { displayStorageKey, type DisplayPrefs } from "../../state";
import type { BoardKind, ProgressBoardData, ProgressTask } from "../../types";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import { BoardView } from "../../views/BoardView";
import { dotOf, menuDots } from "../../__tests__/status-dots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const captured: { props: KanbanBoardProps<unknown> | null } = { props: null };

vi.mock("~/components/board/KanbanBoard", async () => {
  const React = await import("react");
  return {
    KanbanBoard: (props: KanbanBoardProps<{ key: string }>) => {
      captured.props = props as KanbanBoardProps<unknown>;
      return React.createElement(
        "div",
        null,
        props.error ? React.createElement("p", { role: "alert" }, props.error) : null,
        props.columns.map((c) =>
          React.createElement(
            "section",
            { key: c.id, "data-column": c.id },
            React.createElement("h3", null, c.title),
            React.createElement("div", { "data-extra": true }, c.headerExtra),
            c.cards.map((card) =>
              React.createElement("div", { key: card.key }, props.renderCard(card, { isDragging: false, dragHandleProps: {} })),
            ),
            c.cards.length === 0 ? c.renderEmpty?.() : null,
            c.listFooter,
          ),
        ),
      );
    },
  };
});

const DAY = 86_400_000;
const start = Date.UTC(2026, 9, 26);
const sprint = (i: number) => start + i * 7 * DAY;
const iso = (ms: number) => new Date(ms).toISOString();

const members = [
  { id: "u1", name: "Ada Lovelace", photoUrl: null },
  { id: "u2", name: "Grace Hopper", photoUrl: null },
  { id: "u3", name: "Linus Torvalds", photoUrl: null },
];

function task(over: Partial<ProgressTask> & { id: string }): ProgressTask {
  return {
    title: `Task ${over.id}`,
    description: null,
    status: "Todo",
    priority: "Normal",
    position: 0,
    dueAt: iso(sprint(1) + 6 * DAY),
    startsAt: null,
    epicId: null,
    storyId: null,
    dependsOn: [],
    checklist: null,
    assignees: [],
    domain: null,
    githubIssueUrl: null,
    githubIssueNumber: null,
    files: [],
    commentCount: 0,
    createdBy: { id: "u1", name: "Ada Lovelace" },
    createdAt: "",
    activityAt: "",
    hasUnread: false,
    sprintStartsOn: sprint(1),
    carryCount: 0,
    carriedAt: null,
    completedAt: null,
    dueAtDefault: true,
    offeringId: null,
    ...over,
  } as ProgressTask;
}

const ada = { id: "u1", name: "Ada Lovelace" };
const grace = { id: "u2", name: "Grace Hopper" };

const baseTasks = (): ProgressTask[] => [
  task({ id: "a", status: "Todo", storyId: "s1", assignees: [ada] }),
  task({ id: "b", status: "InProgress", storyId: "s2" }),
  task({ id: "c", status: "Done", assignees: [ada, grace], completedAt: iso(sprint(1)) }),
  task({ id: "d", status: "Cancelled" }),
  task({ id: "e", status: "Backlog", sprintStartsOn: null }),
  task({
    id: "f",
    status: "Todo",
    storyId: "s1",
    assignees: [grace],
    carryCount: 3,
    carriedAt: iso(sprint(1) + 3600_000),
  }),
  task({ id: "g", status: "Done", sprintStartsOn: sprint(0), completedAt: iso(sprint(0) + 2 * DAY) }),
  task({ id: "h", status: "Todo", sprintStartsOn: sprint(2) }),
];

const options = {
  members: [],
  stories: [
    { id: "s1", title: "Login story", epicId: "e1" },
    { id: "s2", title: "Billing story", epicId: "e1" },
  ],
  epics: [],
  offerings: [
    { id: "o1", name: "Intro to Design", type: "Miniseries", status: "Published", startsOn: null, endsOn: null, sessions: [], thisTerm: true },
    { id: "o2", name: "Figma workshop", type: "Workshop", status: "Published", startsOn: null, endsOn: null, sessions: [], thisTerm: true },
  ],
} as unknown as TaskBoardOptions;

function data(kind: BoardKind, over: Partial<ProgressBoardData> = {}): ProgressBoardData {
  const sprints = [0, 1, 2].map((i) => ({
    number: i + 5,
    startsOn: sprint(i),
    endsOn: sprint(i) + 6 * DAY,
    dueDefault: sprint(i) + 6 * DAY,
  }));
  return {
    boardKind: kind,
    projectId: "p1",
    projectName: "Dalimap",
    teamSizes: {},
    anchor: "Monday",
    weekday: null,
    meetingId: null,
    todayMs: sprint(1) + DAY,
    terms: [{ id: "t1", code: "26F", startMs: start - 30 * DAY, endMs: start + 40 * DAY, runs: true, sprints }],
    currentTermId: "t1",
    currentSprintStart: sprint(1),
    canEditSettings: true,
    meetingOptions: [],
    labMilestones: [],
    members,
    rollups: { stories: {}, epics: {} },
    taskFields: {},
    ...over,
  };
}

function Harness({ openTask }: { openTask: (id: string) => void }) {
  const sprintSel = useSprintSelection();
  const { filters } = useBoardFilters();
  const { prefs } = useDisplayPrefs();
  const { openTask: open } = useSidePanel();
  return (
    <BoardView
      tasks={[]}
      allTasks={useProgressTasks()}
      sprint={sprintSel}
      filters={filters}
      display={prefs}
      openTask={(id) => {
        openTask(id);
        open(id);
      }}
    />
  );
}

import { useProgress } from "../../context";
function useProgressTasks() {
  return useProgress().tasks;
}

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;
let responses: Record<string, unknown>;

async function mount(
  opts: {
    kind?: BoardKind;
    url?: string;
    stored?: Partial<DisplayPrefs>;
    tasks?: ProgressTask[];
    boardData?: Partial<ProgressBoardData>;
    canEdit?: boolean;
    openTask?: (id: string) => void;
    options?: TaskBoardOptions;
  } = {},
) {
  const kind = opts.kind ?? "Standard";
  if (opts.stored) {
    localStorage.setItem(
      displayStorageKey("p1"),
      JSON.stringify({ cardFields: { parent: true, owner: true, deadline: true, carry: true }, showEmptyGroups: false, showDone: true, columns: {}, ...opts.stored }),
    );
  }
  const tasks = opts.tasks ?? baseTasks();
  const taskFields = Object.fromEntries(
    tasks.map((t) => [
      t.id,
      {
        sprintStartsOn: t.sprintStartsOn,
        carryCount: t.carryCount,
        carriedAt: t.carriedAt,
        completedAt: t.completedAt,
        dueAtDefault: t.dueAtDefault,
        offeringId: t.offeringId,
        outreach: null,
      },
    ]),
  );
  const boardData = data(kind, { taskFields, ...opts.boardData });
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <ProgressProvider
              value={{
                data: boardData,
                tasks,
                options: opts.options ?? options,
                canEdit: opts.canEdit ?? true,
                currentUserId: "u1",
                currentUserName: "Ada Lovelace",
                timeline: null,
              }}
            >
              <DialogProvider>
                <NewTaskProvider>
                  <Harness openTask={opts.openTask ?? (() => {})} />
                  <NewTaskDialog />
                </NewTaskProvider>
              </DialogProvider>
            </ProgressProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [opts.url ?? "/"] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
}

const columnIds = () => [...container.querySelectorAll("[data-column]")].map((c) => c.getAttribute("data-column"));
const column = (id: string) => container.querySelector(`[data-column="${id}"]`) as HTMLElement;
const cardsIn = (id: string) => [...column(id).querySelectorAll('[data-testid="progress-card"]')].map((c) => c.textContent ?? "");

async function drag(taskId: string, fromKey: string, toKey: string) {
  await act(async () => {
    captured.props!.onDragEnd({
      active: { id: `${fromKey}|${taskId}`, data: { current: { taskId, fromKey } } },
      over: { id: toKey },
    } as never);
  });
}

function calls(match: string, method?: string) {
  return fetchMock.mock.calls.filter(
    ([url, init]) => String(url).includes(match) && (!method || (init as RequestInit).method === method),
  );
}
const bodyOf = (call: unknown[]) => JSON.parse((call[1] as RequestInit).body as string);

async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function enter(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
}
async function click(el: Element | null) {
  await act(async () => {
    (el as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}
const button = (text: string, scope: ParentNode = document.body) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text) ?? null;

beforeEach(() => {
  localStorage.clear();
  captured.props = null;
  responses = {};
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    const body = Object.entries(responses).find(([k]) => key.includes(k))?.[1] ?? {};
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("BoardView grouping", () => {
  it("groups by status by default and scopes to the selected sprint", async () => {
    await mount();
    expect(columnIds()).toEqual(["rail:backlog", "Todo", "InProgress", "InReview", "Done", "Cancelled"]);
    expect(cardsIn("Todo").join(" ")).toContain("Task a");
    expect(cardsIn("Todo").join(" ")).not.toContain("Task h");
    expect(cardsIn("Done").join(" ")).not.toContain("Task g");
  });

  it("hides Done and Cancelled when Show done is off", async () => {
    await mount({ stored: { showDone: false } });
    expect(columnIds()).toEqual(["rail:backlog", "Todo", "InProgress", "InReview"]);
  });

  it("lets the URL group override the stored group", async () => {
    await mount({ stored: { group: "owner" }, url: "/?group=story" });
    expect(columnIds().slice(1)).toEqual(["story:s1", "story:s2", "story:none"]);
  });

  it("uses the stored group when the URL has none", async () => {
    await mount({ stored: { group: "owner" } });
    expect(columnIds().slice(1)).toEqual(["owner:u1", "owner:u2", "owner:none"]);
  });

  it("shows empty owner columns only when asked", async () => {
    await mount({ stored: { group: "owner", showEmptyGroups: true } });
    expect(columnIds().slice(1)).toContain("owner:u3");
  });

  it("shows a multi-assignee task in each owner's column", async () => {
    await mount({ stored: { group: "owner" } });
    expect(cardsIn("owner:u1").join(" ")).toContain("Task c");
    expect(cardsIn("owner:u2").join(" ")).toContain("Task c");
  });

  it("shows the status instead of the story name on story-grouped cards", async () => {
    await mount({ url: "/?group=story" });
    const first = cardsIn("story:s1")[0]!;
    expect(first).toContain("To do");
    expect(first).not.toContain("Login story");
  });

  it("shows the story name on status-grouped cards and the carry chip", async () => {
    await mount();
    expect(cardsIn("Todo").join(" ")).toContain("Login story");
    expect(cardsIn("Todo").join(" ")).toContain("From sprint 5 · 3×");
  });

  it("tags a card whose story or epic is archived", async () => {
    const archived = {
      ...options,
      stories: [options.stories[0], { ...options.stories[1], archived: true }],
    } as unknown as TaskBoardOptions;
    await mount({ options: archived });
    const tagged = (id: string) =>
      [...column(id).querySelectorAll('[data-testid="progress-card"]')].map((c) => c.textContent?.includes("Archived"));
    expect(cardsIn("InProgress")[0]).toContain("Billing story");
    expect(tagged("InProgress")).toEqual([true]);
    expect(tagged("Todo").every((t) => !t)).toBe(true);
  });

  it("tags an archived story's column and offers no quick add there", async () => {
    const archived = {
      ...options,
      stories: [options.stories[0], { ...options.stories[1], archived: true }],
    } as unknown as TaskBoardOptions;
    await mount({ url: "/?group=story", options: archived });
    expect(column("story:s2").querySelector("h3")!.textContent).toContain("Archived");
    expect(column("story:s1").querySelector("h3")!.textContent).not.toContain("Archived");
    expect(button("Add task", column("story:s2"))).toBeNull();
    expect(button("Add task", column("story:s1"))).not.toBeNull();
  });

  it("hides card fields turned off", async () => {
    await mount({ stored: { cardFields: { parent: false, owner: true, deadline: true, carry: false, status: true, email: true } } });
    expect(cardsIn("Todo").join(" ")).not.toContain("Login story");
    expect(cardsIn("Todo").join(" ")).not.toContain("From sprint");
  });

  it("offers only status and owner grouping on the Core board and shows no parent", async () => {
    await mount({ kind: "CoreBoard", stored: { group: "story" } });
    expect(columnIds()).toEqual(["rail:backlog", "Todo", "InProgress", "InReview", "Done", "Cancelled"]);
    expect(cardsIn("Todo").join(" ")).not.toContain("Login story");
  });

  it("counts the backlog on a collapsed rail and expands it", async () => {
    await mount();
    expect(container.querySelector('[data-testid="backlog-count"]')?.textContent).toBe("1");
    await click(button("Expand backlog"));
    expect(cardsIn("rail:backlog").join(" ")).toContain("Task e");
  });

  it("lets columns grow with the page on phones and caps them with their own scroll only from md up", async () => {
    await mount();
    const todo = captured.props!.columns.find((c) => c.id === "Todo")!;
    const classes = todo.listClassName!.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["md:min-h-[240px]", "md:max-h-[calc(100vh-18rem)]", "md:overflow-y-auto"]));
    expect(classes.filter((c) => /^(min-h|max-h|overflow)/.test(c))).toEqual([]);
  });

  it("hides the sideways expand arrow of a collapsed backlog on phones and makes the row itself the tap target", async () => {
    await mount();
    const rail = captured.props!.columns.find((c) => c.id === "rail:backlog")!;
    expect(rail.collapsed).toBe(true);
    const row = container.querySelector('[data-testid="backlog-count"]')!.closest("button")!;
    expect(row.className.split(" ")).toEqual(expect.arrayContaining(["min-h-[40px]", "w-full", "md:min-h-0", "md:w-auto"]));
  });

  it("opens the task from a card", async () => {
    const openTask = vi.fn();
    await mount({ openTask });
    await click(column("Todo").querySelector('[data-testid="progress-card"] [role="button"]'));
    expect(openTask).toHaveBeenCalledWith("a");
  });
});

describe("BoardView banners", () => {
  it("shows the lab milestone banner for the sprint on project boards only", async () => {
    const labMilestones = [
      { id: "m1", termId: "t1", week: 3, kind: "Milestone", title: "Bug hunt week", notes: "Every team logs and triages bugs.", startsOn: sprint(1) + DAY, endsOn: sprint(1) + 5 * DAY },
    ];
    await mount({ boardData: { labMilestones } });
    const banner = container.querySelector('[data-testid="milestone-banner"]')!;
    expect(banner.textContent).toContain("Bug hunt week");
    expect(banner.textContent).not.toContain("Lab milestone");
    expect(banner.textContent).not.toContain("set by Core");
    act(() => root.unmount());
    container.remove();
    await mount({ kind: "CoreBoard", boardData: { labMilestones } });
    expect(container.querySelector('[data-testid="milestone-banner"]')).toBeNull();
  });

  it("does not show a milestone outside the selected sprint", async () => {
    const labMilestones = [
      { id: "m1", termId: "t1", week: 6, kind: "Milestone", title: "Demo day", notes: null, startsOn: sprint(2) + DAY, endsOn: sprint(2) + 2 * DAY },
    ];
    await mount({ boardData: { labMilestones } });
    expect(container.querySelector('[data-testid="milestone-banner"]')).toBeNull();
  });

  it("shows the wrap-up with counts and dismisses it per sprint", async () => {
    await mount();
    const wrap = container.querySelector('[data-testid="wrap-up"]')!;
    expect(wrap.textContent).toContain("Sprint 5 wrapped up");
    expect(wrap.textContent).toContain("Unfinished tasks moved into sprint 6 after the week boundary.");
    expect(wrap.textContent).toContain("1 done");
    expect(wrap.textContent).toContain("1 moved");
    expect(wrap.textContent).toContain("1 moved 3 sprints running");
    await click(button("Dismiss sprint summary"));
    expect(container.querySelector('[data-testid="wrap-up"]')).toBeNull();
    expect(localStorage.getItem(`dali.progress.wrapup.p1.${sprint(1)}`)).toBe("true");
  });

  it("stays hidden after a remount once dismissed", async () => {
    localStorage.setItem(`dali.progress.wrapup.p1.${sprint(1)}`, "true");
    await mount();
    expect(container.querySelector('[data-testid="wrap-up"]')).toBeNull();
  });

  it("names the meeting boundary for meeting boards", async () => {
    await mount({ boardData: { anchor: "Meeting" } });
    expect(container.querySelector('[data-testid="wrap-up"]')!.textContent).toContain("after the meeting");
  });

  it("is hidden after the first days of the sprint and on other sprints", async () => {
    await mount({ boardData: { todayMs: sprint(1) + 4 * DAY } });
    expect(container.querySelector('[data-testid="wrap-up"]')).toBeNull();
  });

  it("lists moved tasks with To backlog, which moves them to Backlog", async () => {
    await mount();
    await click(button("Review moved tasks"));
    const list = document.body.querySelector('[data-testid="wrap-up-list"]')!;
    expect(list.textContent).toContain("Task f");
    await click(button("To backlog", list));
    expect(bodyOf(calls("/api/tasks/f/move", "POST")[0]!)).toMatchObject({ status: "Backlog" });
  });

  it("splits a moved task into a continued copy and finishes the original", async () => {
    responses["POST /api/projects/p1/tasks"] = { id: "new1" };
    await mount();
    await click(button("Review moved tasks"));
    const list = document.body.querySelector('[data-testid="wrap-up-list"]')!;
    await click(button("Split", list));
    expect(bodyOf(calls("/api/projects/p1/tasks", "POST")[0]!)).toMatchObject({ title: "Task f (continued)", status: "Todo", storyId: "s1" });
    expect(bodyOf(calls("/api/projects/p1/tasks", "POST")[0]!)).toMatchObject({ assigneeIds: ["u2"] });
    expect(calls("/api/tasks/new1", "PATCH")).toHaveLength(0);
    expect(bodyOf(calls("/api/tasks/f/move", "POST")[0]!)).toEqual({ status: "Done" });
  });
});

describe("BoardView drops", () => {
  it("writes status through move with the target column order", async () => {
    await mount();
    await drag("a", "Todo", "InReview");
    const [call] = calls("/api/tasks/a/move", "POST");
    expect(bodyOf(call!)).toEqual({ status: "InReview", orderedIds: ["a"] });
    expect(calls("/api/tasks/a", "PATCH")).toHaveLength(0);
  });

  it("toasts the auto-assignment and undoes it", async () => {
    responses["/api/tasks/e/move"] = { ok: true, autoAssignedUserId: "u1" };
    await mount();
    await drag("e", "rail:backlog", "InProgress");
    expect(document.body.textContent).toContain("Task e is now assigned to you.");
    expect(cardsIn("InProgress").join(" ")).toContain("Task e");
    await click(button("Undo"));
    expect(bodyOf(calls("/api/tasks/e", "PATCH").at(-1)!)).toEqual({ assigneeIds: [] });
  });

  it("sets the sprint when a backlog card lands in a column", async () => {
    await mount();
    await drag("e", "rail:backlog", "Todo");
    expect(bodyOf(calls("/api/tasks/e", "PATCH")[0]!)).toEqual({ sprintStartsOn: iso(sprint(1)) });
    expect(bodyOf(calls("/api/tasks/e/move", "POST")[0]!)).toMatchObject({ status: "Todo" });
  });

  it("writes only the story in story grouping and never calls move or toasts", async () => {
    await mount({ url: "/?group=story" });
    await drag("a", "story:s1", "story:s2");
    expect(bodyOf(calls("/api/tasks/a", "PATCH")[0]!)).toEqual({ storyId: "s2" });
    expect(calls("/move")).toHaveLength(0);
    expect(document.body.textContent).not.toContain("is now assigned to you");
  });

  it("clears the story when dropped on No story", async () => {
    await mount({ url: "/?group=story" });
    await drag("a", "story:s1", "story:none");
    expect(bodyOf(calls("/api/tasks/a", "PATCH")[0]!)).toEqual({ storyId: null });
  });

  it("writes only the offering in offering grouping and never calls move", async () => {
    const edu = { kind: "EducationBoard" as const, url: "/?group=offering", boardData: { anchor: "None" as const, terms: [], currentSprintStart: null } };
    await mount({
      ...edu,
      tasks: [task({ id: "a", offeringId: "o1", sprintStartsOn: null }), task({ id: "b", sprintStartsOn: null })],
    });
    expect(columnIds()).toEqual(["rail:backlog", "offering:o1", "offering:none"]);
    await drag("a", "offering:o1", "offering:o2");
    expect(calls("/api/tasks/a", "PATCH")).toHaveLength(0);
    await drag("b", "offering:none", "offering:o1");
    expect(bodyOf(calls("/api/tasks/b", "PATCH")[0]!)).toEqual({ offeringId: "o1" });
    expect(calls("/move")).toHaveLength(0);
    expect(document.body.textContent).not.toContain("is now assigned to you");
  });

  it("clears the offering when dropped on No offering", async () => {
    await mount({
      kind: "EducationBoard",
      url: "/?group=offering",
      boardData: { anchor: "None", terms: [], currentSprintStart: null },
      tasks: [task({ id: "a", offeringId: "o1", sprintStartsOn: null })],
    });
    await drag("a", "offering:o1", "offering:none");
    expect(bodyOf(calls("/api/tasks/a", "PATCH")[0]!)).toEqual({ offeringId: null });
  });

  it("replaces only the source and target owners in owner grouping", async () => {
    await mount({ stored: { group: "owner", showEmptyGroups: true } });
    await drag("c", "owner:u1", "owner:u3");
    expect(bodyOf(calls("/api/tasks/c", "PATCH")[0]!)).toEqual({ assigneeIds: ["u2", "u3"] });
    expect(calls("/move")).toHaveLength(0);
  });

  it("removes the source owner when dropped on Unassigned", async () => {
    await mount({ stored: { group: "owner" } });
    await drag("a", "owner:u1", "owner:none");
    expect(bodyOf(calls("/api/tasks/a", "PATCH")[0]!)).toEqual({ assigneeIds: [] });
  });

  it("ignores drops when the user cannot edit", async () => {
    await mount({ canEdit: false });
    await drag("a", "Todo", "InReview");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rolls back and shows the error when the save fails", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: "Nope" }), { status: 400 }));
    await mount();
    await drag("a", "Todo", "InReview");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Nope");
    expect(cardsIn("Todo").join(" ")).toContain("Task a");
  });

  it("shows status colors in the card's status menu, the current one included", async () => {
    await mount({ url: "/?group=story" });
    expect(dotOf(container.querySelector('button[aria-label="Status: To do"]'))).toBe("queued");
    await click(container.querySelector('button[aria-label="Status: To do"]'));
    expect(menuDots()).toEqual({
      "To do": "queued",
      "In progress": "active",
      "In review": "waiting",
      Done: "done",
      Cancelled: "stopped",
    });
  });

  it("changes status from the card chip in story grouping", async () => {
    await mount({ url: "/?group=story" });
    await click(container.querySelector('button[aria-label="Status: To do"]'));
    const item = [...document.body.querySelectorAll("[role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]")].find((i) => i.textContent === "In review")!;
    await click(item);
    expect(bodyOf(calls("/api/tasks/a/move", "POST")[0]!)).toMatchObject({ status: "InReview" });
  });
});

describe("BoardView Add task", () => {
  const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
  const titleInput = () => dialog()!.querySelector<HTMLInputElement>('[aria-label="Task title"]')!;
  const created = () => calls("/api/projects/p1/tasks", "POST").map(bodyOf);

  async function add(columnId: string, title: string) {
    await click(button("Add task", column(columnId)));
    await type(titleInput(), title);
    await enter(titleInput());
  }

  it("opens the New task dialog instead of a form inside the column", async () => {
    await mount();
    expect(dialog()).toBeNull();
    await click(button("Add task", column("InProgress")));
    expect(dialog()!.textContent).toContain("New task");
    expect(column("InProgress").querySelector("input")).toBeNull();
  });

  it("fills in status, sprint and creator in status grouping, then closes", async () => {
    responses["POST /api/projects/p1/tasks"] = { id: "n1" };
    await mount();
    await add("InProgress", "Wire it");
    expect(created()).toEqual([
      { title: "Wire it", status: "InProgress", assigneeIds: ["u1"], sprintStartsOn: iso(sprint(1)) },
    ]);
    expect(dialog()).toBeNull();
  });

  it("fills in the story in story grouping", async () => {
    responses["POST /api/projects/p1/tasks"] = { id: "n2" };
    await mount({ url: "/?group=story" });
    await add("story:s2", "Bill it");
    expect(created()[0]).toMatchObject({ title: "Bill it", status: "Todo", storyId: "s2" });
  });

  it("leaves the story empty from the No story column even with a story's task open", async () => {
    responses["POST /api/projects/p1/tasks"] = { id: "n5" };
    await mount({ url: "/?group=story&side=task:a", tasks: [...baseTasks(), task({ id: "n" })] });
    await add("story:none", "Loose");
    expect(created()[0]).not.toHaveProperty("storyId");
  });

  it("fills in the offering in offering grouping", async () => {
    responses["POST /api/projects/p1/tasks"] = { id: "n6" };
    await mount({ kind: "EducationBoard", stored: { group: "offering", showEmptyGroups: true } });
    await add("offering:o1", "Print handouts");
    expect(created()[0]).toMatchObject({ title: "Print handouts", offeringId: "o1" });
  });

  it("assigns the column's owner in owner grouping", async () => {
    responses["POST /api/projects/p1/tasks"] = { id: "n3" };
    await mount({ stored: { group: "owner" } });
    await add("owner:u2", "Hers");
    expect(created()[0]).toMatchObject({ assigneeIds: ["u2"] });
  });

  it("leaves a task unassigned from the Unassigned column", async () => {
    responses["POST /api/projects/p1/tasks"] = { id: "n4" };
    await mount({ stored: { group: "owner" } });
    await add("owner:none", "Nobody's");
    expect(created()).toHaveLength(1);
    expect(created()[0]).not.toHaveProperty("assigneeIds");
  });

  it("does not create an empty title and hides Add task when read-only", async () => {
    await mount();
    await add("Todo", "   ");
    expect(created()).toHaveLength(0);
    act(() => root.unmount());
    container.remove();
    await mount({ canEdit: false });
    expect(button("Add task")).toBeNull();
  });
});

describe("BoardView cards", () => {
  const card = (id: string) =>
    [...container.querySelectorAll<HTMLElement>('[data-testid="progress-card"]')].find((c) => c.textContent?.includes(`Task ${id}`))!;

  it("marks only the card whose task panel is open", async () => {
    await mount({ url: "/?side=task:a" });
    expect(card("a").hasAttribute("data-selected")).toBe(true);
    expect(card("b").hasAttribute("data-selected")).toBe(false);
  });

  it("shows the story under the title and No story when a project task has none", async () => {
    await mount({ tasks: [...baseTasks(), task({ id: "n", status: "Todo" })] });
    expect(card("b").querySelector("[data-parent=story]")!.textContent).toBe("Billing story");
    expect(card("n").querySelector("[data-parent=none]")!.textContent).toBe("No story");
  });

  it("leaves the parent slot empty on the Core board", async () => {
    await mount({ kind: "CoreBoard", tasks: [task({ id: "n", status: "Todo" })] });
    expect(card("n").querySelector("[data-parent]")).toBeNull();
  });

  it("titles each status column with its count and shows no empty label", async () => {
    await mount();
    const todo = captured.props!.columns.find((c) => c.id === "Todo")!;
    expect(todo).toMatchObject({ title: "To do", meaning: "queued" });
    expect(todo.count ?? todo.cards.length).toBe(cardsIn("Todo").length);
    expect(captured.props!.emptyLabel).toBeNull();
  });

  it("says an empty column is empty only where Add task doesn't already", async () => {
    await mount({ tasks: [task({ id: "n", status: "Todo" })] });
    expect(column("Done").textContent).toContain("Add task");
    expect(column("Done").textContent).not.toContain("No tasks");
    act(() => root.unmount());
    container.remove();
    await mount({ canEdit: false, tasks: [task({ id: "n", status: "Todo" })] });
    expect(column("Done").textContent).toContain("No tasks");
    expect(column("Todo").textContent).not.toContain("No tasks");
  });
});
