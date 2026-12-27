// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { ProgressTab } from "../../ProgressTab";
import type { ProgressBoardData } from "../../types";
import type { TaskBoardOptions, TaskCardModel } from "~/projects/lib/task-board";
import { menuDots } from "../../__tests__/status-dots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;
const start = Date.UTC(2026, 9, 26);
const sprint6 = start + 7 * DAY;

const sprints = [0, 1, 2].map((i) => ({
  number: i + 5,
  startsOn: start + i * 7 * DAY,
  endsOn: start + i * 7 * DAY + 6 * DAY,
  dueDefault: start + i * 7 * DAY + 6 * DAY,
}));

function fields(sprintStartsOn: number | null, carryCount = 0) {
  return { sprintStartsOn, carryCount, carriedAt: null, completedAt: null, dueAtDefault: false, offeringId: null, outreach: null };
}

const data: ProgressBoardData = {
  boardKind: "Standard",
  projectId: "p1",
  projectName: "Dalimap",
  teamSizes: {},
  anchor: "Monday",
  weekday: null,
  meetingId: null,
  todayMs: start + 8 * DAY,
  terms: [{ id: "t1", code: "26F", startMs: start - 30 * DAY, endMs: start + 40 * DAY, runs: true, sprints }],
  currentTermId: "t1",
  currentSprintStart: sprint6,
  canEditSettings: true,
  meetingOptions: [],
  labMilestones: [],
  members: [{ id: "u1", name: "Ada Lovelace", photoUrl: null }],
  rollups: { stories: {}, epics: {} },
  taskFields: {
    a: fields(sprint6, 2),
    b: fields(sprint6),
    c: fields(sprint6),
    d: fields(sprints[0]!.startsOn),
  },
};

const iso = (ms: number) => new Date(ms).toISOString();
const tasks = [
  { id: "a", title: "Zeta task", status: "Todo", dueAt: iso(start + 6 * DAY), storyId: "s1", epicId: "e1", assignees: [{ id: "u1", name: "Ada Lovelace" }] },
  { id: "b", title: "Alpha task", status: "InProgress", dueAt: iso(start + 9 * DAY), storyId: null, epicId: null, assignees: [] },
  { id: "c", title: "Finished task", status: "Done", dueAt: null, storyId: null, epicId: null, assignees: [] },
  { id: "d", title: "Old sprint task", status: "Todo", dueAt: null, storyId: null, epicId: null, assignees: [] },
] as unknown as TaskCardModel[];

const options = {
  members: [{ id: "u1", name: "Ada Lovelace", photoUrl: null, domainId: null }],
  stories: [{ id: "s1", title: "Login story", epicId: "e1" }],
  epics: [{ id: "e1", title: "Auth epic", termIds: [] }],
} as unknown as TaskBoardOptions;

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

async function render(url = "/?view=list", canEdit = true, boardTasks: TaskCardModel[] = tasks, boardOptions = options, board = data) {
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <ProgressTab data={board} tasks={boardTasks} options={boardOptions} canEdit={canEdit} currentUserId="u1" currentUserName="Ada" timeline={null} />
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
  return router;
}

beforeEach(() => {
  window.localStorage.clear();
  fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ updated: 1, failed: 0, results: [{ taskId: "a", ok: true }] }), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const titles = () => [...container.querySelectorAll("tbody tr td:nth-child(2) button")].map((b) => b.textContent);
const headers = () => [...container.querySelectorAll("thead th")].map((h) => h.textContent);
const checkbox = (label: string) => container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const bar = () => container.ownerDocument.querySelector("[data-testid=list-bulk-bar]");
const click = (el: Element) => act(async () => (el as HTMLElement).click());

describe("ListView", () => {
  it("scopes to the selected sprint, hides nothing else, and sorts by deadline ascending", async () => {
    await render();
    expect(titles()).toEqual(["Zeta task", "Alpha task", "Finished task"]);
  });

  it("gives the task column only the room the others leave, so Status and Deadline stay in view", async () => {
    await render();
    const cell = container.querySelector("tbody td:nth-child(2)")!;
    expect([...cell.classList]).toEqual(expect.arrayContaining(["w-full", "max-w-0"]));
    expect(cell.querySelector("button")!.classList).toContain("min-w-0");
  });

  it("hides finished tasks when Show done is off", async () => {
    window.localStorage.setItem("dali.progress.display.p1", JSON.stringify({ showDone: false }));
    await render();
    expect(titles()).toEqual(["Zeta task", "Alpha task"]);
  });

  it("shows another sprint through the URL", async () => {
    await render(`/?view=list&sprint=${new Date(start).toISOString().slice(0, 10)}`);
    expect(titles()).toEqual(["Old sprint task"]);
  });

  it("says the sprint is empty, not that filters matched nothing, when no filter is on", async () => {
    await render(`/?view=list&sprint=${new Date(start + 14 * DAY).toISOString().slice(0, 10)}`);
    expect(container.querySelector('[data-empty-state-art="checkboxes"]')).not.toBeNull();
    expect(container.textContent).toContain("No tasks here");
    expect(container.textContent).toContain("Tasks for this sprint will show up here.");
    expect(container.textContent).not.toContain("No tasks match");
  });

  it("says filters matched nothing when a filter hides every task on the board", async () => {
    await render("/?view=list&owner=nobody");
    expect(container.textContent).toContain("No tasks match");
    expect(container.textContent).not.toContain("No tasks yet");
  });

  it("shows the search art when filters leave no tasks", async () => {
    await render("/?view=list&owner=nobody");
    expect(container.querySelector("[data-no-results]")).not.toBeNull();
    await click([...container.querySelectorAll("button")].find((b) => b.textContent === "Clear filters")!);
    expect(titles()).toHaveLength(3);
  });

  it("still calls an empty sprint empty when a filter is on", async () => {
    await render(`/?view=list&sprint=${new Date(start + 14 * DAY).toISOString().slice(0, 10)}&overdue=1`);
    expect(container.textContent).toContain("No tasks here");
    expect(container.textContent).not.toContain("No tasks match");
  });

  describe("when something other than a filter hides every task", () => {
    const button = (text: string) => [...container.querySelectorAll('[data-testid="list-empty"] button')].find((b) => b.textContent === text) ?? null;
    const hideDone = () => window.localStorage.setItem("dali.progress.display.p1", JSON.stringify({ showDone: false }));
    const education: ProgressBoardData = {
      ...data,
      boardKind: "EducationBoard",
      terms: [],
      currentSprintStart: null,
      taskFields: { later: fields(null), finished: fields(null) },
    };
    const later = { ...tasks[1]!, id: "later", title: "Later work", dueAt: iso(data.todayMs + 40 * DAY) };
    const finished = { ...later, id: "finished", title: "Finished work", status: "Done" as const };

    it("offers the finished tasks, not Clear filters, when Show done is off", async () => {
      hideDone();
      await render("/?view=list", true, tasks.filter((t) => t.id === "c"));
      expect(container.textContent).toContain("No tasks to show");
      expect(container.textContent).not.toContain("No tasks here");
      expect(button("Clear filters")).toBeNull();
      await click(button("Show done")!);
      expect(titles()).toEqual(["Finished task"]);
    });

    it("offers both when what a filter matches is finished", async () => {
      hideDone();
      const mine = { ...tasks[2]!, assignees: tasks[0]!.assignees };
      const router = await render("/?view=list&owner=u1", true, [mine]);
      expect(button("Show done")).not.toBeNull();
      await click(button("Clear filters")!);
      expect(router.state.location.search).not.toContain("owner");
    });

    it("offers all open tasks on the education list when they are due later", async () => {
      await render("/?view=list", true, [later], options, education);
      expect(button("Clear filters")).toBeNull();
      await click(button("Show all open")!);
      expect(titles()).toEqual(["Later work"]);
    });

    it("offers nothing when the education list has only finished tasks due later", async () => {
      await render("/?view=list", true, [finished], options, education);
      expect(container.textContent).toContain("Nothing is open here.");
      expect(container.querySelectorAll('[data-testid="list-empty"] button')).toHaveLength(0);
    });
  });

  it("puts the empty state outside the sideways-scrolling table so it stays on screen", async () => {
    await render("/?view=list", true, []);
    const empty = container.querySelector('[data-testid="list-empty"]')!;
    expect(empty.closest("table")).toBeNull();
    expect(empty.closest(".overflow-x-auto")).toBeNull();
  });

  it("shows the checkboxes art when the board has no tasks", async () => {
    await render("/?view=list", true, []);
    expect(container.querySelector('[data-empty-state-art="checkboxes"]')).not.toBeNull();
    expect(container.textContent).toContain("No tasks yet");
  });

  it("sorts when a header is clicked and flips on a second click", async () => {
    await render();
    const taskHeader = [...container.querySelectorAll("thead th button")].find((b) => b.textContent === "Task")!;
    await click(taskHeader);
    expect(titles()).toEqual(["Alpha task", "Finished task", "Zeta task"]);
    await click(taskHeader);
    expect(titles()).toEqual(["Zeta task", "Finished task", "Alpha task"]);
    expect(taskHeader.closest("th")!.getAttribute("aria-sort")).toBe("descending");
  });

  it("shows the default columns with Epic off and Task always present", async () => {
    await render();
    expect(headers()).toEqual(["", "Task", "Story", "Status", "Sprint", "Deadline", "Owner", "Moved"]);
  });

  it("leaves Moved count out when nothing moved", async () => {
    const still = {
      ...data,
      taskFields: Object.fromEntries(Object.entries(data.taskFields).map(([id, f]) => [id, { ...f, carryCount: 0 }])),
    };
    await render("/?view=list", true, tasks, options, still);
    expect(headers()).not.toContain("Moved");
  });

  it("tags the story and epic cells of a task whose epic is archived", async () => {
    window.localStorage.setItem("dali.progress.display.p1", JSON.stringify({ columns: { epic: true } }));
    const archived = {
      ...options,
      stories: [{ id: "s1", title: "Login story", epicId: "e1", archived: true }],
      epics: [{ id: "e1", title: "Auth epic", termIds: [], archived: true }],
    } as unknown as TaskBoardOptions;
    await render("/?view=list", true, tasks, archived);
    const rows = [...container.querySelectorAll("tbody tr")];
    const zeta = rows.find((r) => r.textContent?.includes("Zeta task"))!;
    const alpha = rows.find((r) => r.textContent?.includes("Alpha task"))!;
    const tags = [...zeta.querySelectorAll("td")].filter((td) => td.textContent?.includes("Archived"));
    expect(tags.map((td) => td.textContent)).toEqual(["Login storyArchived", "Auth epicArchived"]);
    expect(alpha.textContent).not.toContain("Archived");
  });

  it("shows no tag when the parent is live", async () => {
    await render();
    expect(container.querySelector("tbody")!.textContent).toContain("Login story");
    expect(container.querySelector("tbody")!.textContent).not.toContain("Archived");
  });

  it("adds the Epic column when toggled on and drops a hidden column", async () => {
    window.localStorage.setItem("dali.progress.display.p1", JSON.stringify({ columns: { epic: true, owner: false } }));
    await render();
    expect(headers()).toContain("Epic");
    expect(headers()).not.toContain("Owner");
    expect(headers()).toContain("Task");
    expect(container.textContent).toContain("Auth epic");
  });

  it("marks overdue and soon deadlines and shows the moved chip", async () => {
    await render();
    const tones = [...container.querySelectorAll("[data-tone]")].map((n) => n.getAttribute("data-tone"));
    expect(tones).toEqual(["overdue", "soon"]);
    const label = [...container.querySelectorAll("tbody span")].find((n) => n.textContent === "From sprint 5 · 2×")!;
    expect(label.className).toContain("2xl:not-sr-only");
    expect(label.previousElementSibling!.textContent).toBe("2×");
  });

  it("gives a shortened story name in full on hover, and the task name the most room", async () => {
    await render();
    const row = [...container.querySelectorAll("tbody tr")].find((r) => r.textContent!.includes("Zeta task"))!;
    const story = row.querySelector("td:nth-child(3) [title]")!;
    expect(story.getAttribute("title")).toBe(story.textContent);
    expect(row.querySelector("td:nth-child(2)")!.className).toContain("w-full");
  });

  it("opens the task panel from the title button", async () => {
    const router = await render();
    await click(container.querySelector("tbody tr td:nth-child(2) button")!);
    expect(router.state.location.search).toContain("side=task%3Aa");
  });

  it("has no selection controls for viewers who cannot edit", async () => {
    await render("/?view=list", false);
    expect(container.querySelector("input[type=checkbox]")).toBeNull();
  });

  it("selects rows, selects all, and clears with Esc and the close button", async () => {
    await render();
    expect(bar()).toBeNull();
    await click(checkbox("Select Zeta task"));
    expect(bar()!.textContent).toContain("1 selected");
    await click(checkbox("Select all tasks"));
    expect(bar()!.textContent).toContain("3 selected");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(bar()).toBeNull();
    await click(checkbox("Select Zeta task"));
    await click(bar()!.querySelector("[aria-label='Clear selection']")!);
    expect(bar()).toBeNull();
  });

  it("selects a range with shift-click and all rows with Cmd+A", async () => {
    await render();
    const order = titles();
    await click(checkbox(`Select ${order[0]}`));
    await act(async () => {
      checkbox(`Select ${order[2]}`).dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    });
    expect(bar()!.textContent).toContain("3 selected");
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", metaKey: true, cancelable: true }));
    });
    expect(bar()!.textContent).toContain("3 selected");
  });

  it("leaves Cmd+A alone for viewers who cannot edit", async () => {
    await render("/?view=list", false);
    const e = new KeyboardEvent("keydown", { key: "a", metaKey: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(e);
    });
    expect(e.defaultPrevented).toBe(false);
  });

  it("sends To backlog for the selected tasks and clears the selection", async () => {
    await render();
    await click(checkbox("Select Zeta task"));
    await click(checkbox("Select Alpha task"));
    const backlog = [...bar()!.querySelectorAll("button")].find((b) => b.textContent === "To backlog")!;
    await click(backlog);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/projects/p1/tasks/bulk");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ taskIds: ["a", "b"], op: "backlog" });
    expect(bar()).toBeNull();
  });

  it("shows status colors in the Status menu", async () => {
    await render();
    await click(checkbox("Select Zeta task"));
    await click([...bar()!.querySelectorAll("button")].find((b) => b.textContent === "Status")!);
    expect(menuDots()).toEqual({
      Backlog: "unset",
      "To do": "queued",
      "In progress": "active",
      "In review": "waiting",
      Done: "done",
      Cancelled: "stopped",
    });
  });

  it("sends a status change from the Status menu", async () => {
    await render();
    await click(checkbox("Select Zeta task"));
    await click([...bar()!.querySelectorAll("button")].find((b) => b.textContent === "Status")!);
    const item = [...document.querySelectorAll("[role=menuitem]")].find((i) => i.textContent === "In review")!;
    await click(item);
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      taskIds: ["a"],
      op: "status",
      value: "InReview",
    });
  });

  it("sends End of their sprint from the Deadline popover", async () => {
    await render();
    await click(checkbox("Select Zeta task"));
    await click([...bar()!.querySelectorAll("button")].find((b) => b.textContent === "Deadline")!);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "End of their sprint")!);
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      taskIds: ["a"],
      op: "deadline",
      value: { mode: "sprintEnd" },
    });
  });

  it("keeps failed tasks selected after a partial failure", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ updated: 1, failed: 1, results: [{ taskId: "a", ok: true }, { taskId: "b", ok: false, error: "Nope" }] }),
        { status: 200 },
      ),
    );
    await render();
    await click(checkbox("Select Zeta task"));
    await click(checkbox("Select Alpha task"));
    await click([...bar()!.querySelectorAll("button")].find((b) => b.textContent === "To backlog")!);
    expect(bar()!.textContent).toContain("1 selected");
    expect(checkbox("Select Alpha task").checked).toBe(true);
    expect(document.body.textContent).toContain("1 of 2 tasks could not be updated");
  });
});
