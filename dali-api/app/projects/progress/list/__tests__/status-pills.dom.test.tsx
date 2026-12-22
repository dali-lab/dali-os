// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TASK_STATUSES, type TaskBoardOptions } from "~/projects/lib/task-board";
import { boardData, cleanup, defaultOptions, mockFetch, render, task } from "../../__tests__/harness";
import { dotOf } from "../../__tests__/status-dots";
import { DISPLAY_STORAGE_PREFIX, defaultDisplayPrefs } from "../../state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const COLORS = {
  Backlog: "backlog",
  "To do": "todo",
  "In progress": "progress",
  "In review": "review",
  Done: "done",
  Cancelled: "cancelled",
};

const cellDots = () =>
  Object.fromEntries(
    [...document.querySelectorAll("td")]
      .filter((td) => td.textContent! in COLORS)
      .map((td) => [td.textContent, dotOf(td)]),
  );

beforeEach(() => {
  window.localStorage.clear();
  mockFetch();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("status colors in the list views", () => {
  it("gives each task status its own color in the task list", async () => {
    const tasks = TASK_STATUSES.map((status) => task({ id: status, title: status, status }));
    await render({ url: "/?view=list&sprint=all", tasks });
    expect(cellDots()).toEqual(COLORS);
  });

  it("gives each epic and story status its own color in the outline", async () => {
    window.localStorage.setItem(
      `${DISPLAY_STORAGE_PREFIX}p1`,
      JSON.stringify({ ...defaultDisplayPrefs("Standard"), collapsedEpics: Object.fromEntries(TASK_STATUSES.map((s) => [s, false])) }),
    );
    const rollup = Object.fromEntries(TASK_STATUSES.map((s) => [s, { computed: s, override: null, effective: s }]));
    const options = {
      ...defaultOptions,
      epics: TASK_STATUSES.map((s) => ({ id: s, title: `Epic ${s}`, termIds: [] })),
      stories: [],
    } as unknown as TaskBoardOptions;
    await render({
      url: "/?view=outline",
      options,
      tasks: [],
      data: { ...boardData(), rollups: { stories: {}, epics: rollup } },
      flags: { "epic-story-management": true },
    });
    expect(cellDots()).toEqual(COLORS);
  });
});
