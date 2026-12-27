// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import type { KanbanBoardProps } from "~/components/board/KanbanBoard";
import { ProgressProvider } from "../../context";
import { NewTaskProvider } from "../../new-task";
import { useBoardFilters, useDisplayPrefs, useSidePanel, useSprintSelection } from "../../hooks";
import { displayStorageKey, type DisplayPrefs } from "../../state";
import type { BoardKind, ProgressBoardData, ProgressTask } from "../../types";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import { BoardView } from "../../views/BoardView";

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
  const tasks = opts.tasks ?? attentionTasks();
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
        attentionAckAt: t.attentionAckAt ?? null,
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
            <DialogProvider>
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
              <NewTaskProvider>
                <Harness openTask={opts.openTask ?? (() => {})} />
              </NewTaskProvider>
            </ProgressProvider>
            </DialogProvider>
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


const NOW = sprint(1) + DAY + 12 * 3600_000;
const ago = (days: number) => iso(NOW - days * DAY);

function attentionTasks(): ProgressTask[] {
  return [
    task({ id: "quiet", title: "Queue reports offline", status: "InProgress", assignees: [grace], activityAt: ago(10), epicId: "e1" }),
    task({ id: "review", title: "Review mine", status: "InReview", assignees: [ada], activityAt: ago(5) }),
    task({ id: "fresh", title: "Fresh work", status: "InProgress", assignees: [ada], activityAt: ago(9) }),
    task({ id: "moved", title: "Report detail screen", status: "Todo", assignees: [grace], activityAt: ago(1), carryCount: 3, carriedAt: iso(sprint(1) + 3600_000) }),
    task({ id: "nobody", title: "Log bugs", status: "Todo", activityAt: ago(1) }),
    task({ id: "acked", title: "Acked work", status: "InProgress", assignees: [grace], activityAt: ago(30), attentionAckAt: ago(2) } as Partial<ProgressTask> & { id: string }),
  ];
}

const attention = (over: Record<string, unknown> = {}) => ({
  settings: { inProgressQuietDays: 10, inReviewQuietDays: 5, carrySprints: 3 },
  nowMs: NOW,
  autoClosed: [],
  epics: [],
  ...over,
});

const checkIn = () => container.querySelector('[data-testid="check-in"]') as HTMLElement | null;
const rowFor = (title: string) =>
  [...container.querySelectorAll('[data-testid="check-in-task"]')].find((r) => r.textContent?.includes(title)) as HTMLElement;

describe("flag off", () => {
  it("shows today's wrap-up banner, no check-in, no chips and no outline", async () => {
    await mount({ tasks: attentionTasks() });
    expect(checkIn()).toBeNull();
    expect(container.querySelector('[data-testid="wrap-up"]')).not.toBeNull();
    expect(container.querySelector("[data-attention]")).toBeNull();
    expect(container.textContent).not.toContain("Needs a look");
  });
});

describe("check-in", () => {
  it("wraps each row on a phone so its buttons stay on the screen", async () => {
    await mount({ boardData: { attention: attention() } });
    const row = rowFor("Queue reports offline");
    expect(row.className).toMatch(/(^| )flex-wrap( |$)/);
    expect(row.className).toContain("sm:flex-nowrap");
    expect(row.className).not.toMatch(/(^| )h-10( |$)/);
  });

  it("replaces the wrap-up with counts and one row per flagged task", async () => {
    await mount({ boardData: { attention: attention() } });
    expect(container.querySelector('[data-testid="wrap-up"]')).toBeNull();
    const el = checkIn()!;
    expect(el.textContent).toContain("Sprint 5 wrapped up");
    expect(el.textContent).toContain("1 moved into sprint 6");
    expect(el.textContent).toContain("4 need a look");
    expect(rowFor("Queue reports offline").textContent).toContain("In progress for 10 days with no change");
    expect(rowFor("Review mine").textContent).toContain("In review for 5 days with no change");
    expect(rowFor("Report detail screen").textContent).toContain("Moved 3 sprints running");
    expect(rowFor("Log bugs").textContent).toContain("In this sprint with nobody on it");
    expect(el.textContent).not.toContain("Fresh work");
    expect(el.textContent).not.toContain("Acked work");
  });

  it("asks the assignee through the nudge endpoint and removes the row", async () => {
    await mount({ boardData: { attention: attention() } });
    await click(button("Ask Grace", rowFor("Queue reports offline")));
    expect(calls("/api/tasks/quiet/nudge", "POST")).toHaveLength(1);
    expect(rowFor("Queue reports offline")).toBeUndefined();
  });

  it("moves a quiet task back to To do", async () => {
    await mount({ boardData: { attention: attention() } });
    await click(button("Back to To do", rowFor("Queue reports offline")));
    expect(bodyOf(calls("/api/tasks/quiet/move", "POST")[0]!)).toEqual({ status: "Todo" });
  });

  it("offers Still on it, not Ask, on your own task and Done on a review", async () => {
    await mount({ boardData: { attention: attention() } });
    const row = rowFor("Review mine");
    expect(button("Ask Ada", row)).toBeNull();
    await click(button("Still on it", row));
    expect(calls("/api/tasks/review/attention-ack", "POST")).toHaveLength(1);
    expect(button("Done", rowFor("Review mine") ?? document.body)).toBeNull();
  });

  it("marks a quiet review Done", async () => {
    await mount({ tasks: [task({ id: "r2", title: "Their review", status: "InReview", assignees: [grace], activityAt: ago(6) }) as ProgressTask], boardData: { attention: attention() } });
    await click(button("Done", rowFor("Their review")));
    expect(bodyOf(calls("/api/tasks/r2/move", "POST")[0]!)).toEqual({ status: "Done" });
  });

  it("splits and sends a repeat carry-over to the backlog", async () => {
    responses["POST /api/projects/p1/tasks"] = { id: "new1" };
    await mount({ boardData: { attention: attention() } });
    await click(button("To backlog", rowFor("Report detail screen")));
    expect(bodyOf(calls("/api/tasks/moved/move", "POST")[0]!)).toMatchObject({ status: "Backlog" });
  });

  it("lists who can be assigned on an unassigned task", async () => {
    await mount({ boardData: { attention: attention() } });
    await click(button("Assign", rowFor("Log bugs")));
    const items = [...document.body.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent);
    expect(items).toEqual(["Ada Lovelace", "Grace Hopper", "Linus Torvalds"]);
  });

  it("says so when nobody is on the project to assign", async () => {
    await mount({ boardData: { attention: attention(), members: [] } });
    await click(button("Assign", rowFor("Log bugs")));
    expect(document.body.querySelector('[role="menuitem"]')?.textContent).toBe("No one is on this project yet");
  });

  it("hides the buttons from people who cannot edit", async () => {
    await mount({ canEdit: false, boardData: { attention: attention() } });
    expect(rowFor("Queue reports offline").querySelectorAll("button")).toHaveLength(0);
  });

  it("groups epics past their end into one row with per-epic fixes", async () => {
    const epics = [
      { id: "e1", title: "Trail reports v2", startsAt: iso(start), endsAt: iso(sprint(0) + 6 * DAY) },
      { id: "e2", title: "Offline mode", startsAt: iso(start), endsAt: iso(sprint(0) + 6 * DAY) },
    ];
    await mount({
      tasks: [
        task({ id: "x", status: "Todo", epicId: "e1", assignees: [ada], activityAt: ago(1), sprintStartsOn: sprint(2) }),
        task({ id: "y", status: "Todo", epicId: "e2", assignees: [ada], activityAt: ago(1) }),
      ],
      boardData: { attention: attention({ epics }) },
    });
    const row = container.querySelector('[data-testid="check-in-epics-past-end"]') as HTMLElement;
    expect(row.textContent).toContain("2 epics ran past their end");
    await click(button("Review", row));
    const list = document.body.querySelector('[aria-label="Epics past their end"]') as HTMLElement;
    expect(list.textContent).toContain("Extend to sprint 7");
    expect(list.textContent).toContain("Extend to sprint 6");
    await click(button("Extend to sprint 7", list));
    expect(bodyOf(calls("/api/epics/e1", "POST")[0]!)).toEqual({ endsAt: iso(sprint(2) + 6 * DAY) });
    await click(button("Mark done", list));
    expect(bodyOf(calls("/api/epics/e2", "POST")[0]!)).toEqual({ statusOverride: "Done" });
  });

  it("groups running epics with no tasks and pushes one back a sprint", async () => {
    const epics = [{ id: "e3", title: "Empty epic", startsAt: iso(NOW - 10 * DAY), endsAt: iso(NOW + 30 * DAY) }];
    await mount({ tasks: [], boardData: { attention: attention({ epics }) } });
    const row = container.querySelector('[data-testid="check-in-epics-no-tasks"]') as HTMLElement;
    expect(row.textContent).toContain("1 epic has no tasks");
    await click(button("Review", row));
    await click(button("Push back a sprint", document.body));
    expect(bodyOf(calls("/api/epics/e3", "POST")[0]!)).toEqual({
      startsAt: iso(NOW - 3 * DAY),
      endsAt: iso(NOW + 37 * DAY),
    });
  });

  it("lists tasks closed at term end with Undo and Undo all", async () => {
    await mount({
      tasks: [],
      boardData: { attention: attention({ autoClosed: [{ id: "c1", title: "Old idea" }, { id: "c2", title: "Older idea" }] }) },
    });
    const row = container.querySelector('[data-testid="check-in-auto-closed"]') as HTMLElement;
    expect(row.textContent).toContain("2 backlog tasks closed");
    await click(button("Undo all", row));
    expect(calls("/api/tasks/c1/undo-auto-close", "POST")).toHaveLength(1);
    expect(calls("/api/tasks/c2/undo-auto-close", "POST")).toHaveLength(1);
    expect(container.querySelector('[data-testid="check-in-auto-closed"]')).toBeNull();
  });

  it("dismisses with the existing per-sprint key", async () => {
    await mount({ boardData: { attention: attention() } });
    await click(button("Dismiss", checkIn()!));
    expect(checkIn()).toBeNull();
    expect(localStorage.getItem(`dali.progress.wrapup.p1.${sprint(1)}`)).toBe("true");
  });

  it("shows only the wrap-up line when nothing needs a look", async () => {
    await mount({ tasks: [task({ id: "m", status: "Todo", assignees: [grace], activityAt: ago(1), carriedAt: iso(sprint(1) + 3600_000), carryCount: 1 })], boardData: { attention: attention() } });
    expect(checkIn()!.textContent).toContain("Unfinished tasks moved into sprint 6 after the week boundary.");
    expect(checkIn()!.querySelector('[data-testid="check-in-task"]')).toBeNull();
  });

  it("is absent when there is no wrap-up and nothing to flag", async () => {
    await mount({ tasks: [task({ id: "m", status: "Todo", assignees: [grace], activityAt: ago(1) })], boardData: { attention: attention() } });
    expect(checkIn()).toBeNull();
  });
});

describe("cards", () => {
  it("mark flagged cards with one chip with the quiet time", async () => {
    await mount({ boardData: { attention: attention() } });
    const cards = [...container.querySelectorAll('[data-testid="progress-card"]')] as HTMLElement[];
    const flagged = (title: string) => cards.find((c) => c.textContent?.includes(title))!;
    expect(flagged("Queue reports offline").getAttribute("data-attention")).toBe("true");
    expect(flagged("Queue reports offline").textContent).toContain("10 days");
    expect(flagged("Review mine").textContent).toContain("In review 5 days");
    expect(flagged("Fresh work").hasAttribute("data-attention")).toBe(false);
    expect(flagged("Report detail screen").getAttribute("data-attention")).toBe("true");
  });
});
