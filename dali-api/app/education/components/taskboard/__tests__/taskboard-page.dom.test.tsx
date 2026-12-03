// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Submit, TaskboardData } from "../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fetcher = { state: "idle" as string, data: undefined as unknown, submit: vi.fn() };
const setParams = vi.fn();
vi.mock("react-router", () => ({
  useFetcher: () => fetcher,
  useSearchParams: () => [new URLSearchParams("period=f&week=8"), setParams],
}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn() }) }));
let weekSubmit: Submit | null = null;
vi.mock("../WeekView", () => ({
  WeekView: ({ submit }: { submit: Submit }) => {
    weekSubmit = submit;
    return null;
  },
}));
for (const name of ["TermView", "YearView", "TaskDialog", "MilestoneDialog", "MilestoneDetail", "PeriodDialog", "TermLengthStepper"]) {
  vi.doMock(`../${name}`, () => ({ [name]: () => null }));
}
vi.mock("../taskboard.css", () => ({}));

const { TaskboardPage } = await import("../TaskboardPage");

const data: TaskboardData = {
  termWeeks: 10,
  periods: [{ id: "f", name: "Fall 2026", shortName: "26F", kind: "Term", startDate: "2026-09-13", weekCount: 10 }],
  milestones: [],
  tasks: [],
  members: [],
  today: "2026-11-04",
  current: { periodId: "f", week: 8, between: false },
  viewed: { periodId: "f", week: 8 },
  userId: "me",
};

let container: HTMLDivElement;
let root: Root;
const render = () => act(async () => root.render(createElement(TaskboardPage, data)));

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  fetcher.state = "idle";
  fetcher.data = undefined;
  setParams.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("TaskboardPage after creating a task", () => {
  it("waits for the board to reload before moving to the week view", async () => {
    await render();
    await act(async () => weekSubmit!({ intent: "task-save", title: "Plan the demo" }));

    fetcher.state = "loading";
    fetcher.data = { ok: true, id: "t1" };
    await render();
    expect(setParams).not.toHaveBeenCalled();

    fetcher.state = "idle";
    await render();
    expect(setParams).toHaveBeenCalledTimes(1);
    expect(String(setParams.mock.calls[0][0])).toContain("zoom=week");
  });
});
