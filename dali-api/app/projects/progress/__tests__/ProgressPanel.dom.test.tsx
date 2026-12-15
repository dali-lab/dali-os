// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { boardData, cleanup, click, flush, mockFetch, render, sprints, task } from "./harness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fields = (n: number) => ({
  sprintStartsOn: sprints[1]!.startsOn,
  carryCount: 0,
  carriedAt: null,
  completedAt: null,
  dueAtDefault: true,
  offeringId: null,
  outreach: null,
  n,
});

function data() {
  const base = boardData();
  return {
    ...base,
    taskFields: { t1: fields(1), t2: fields(2), t3: fields(3) } as unknown as typeof base.taskFields,
  };
}

const tasks = [
  task({ id: "t1", title: "Alpha", position: 1 }),
  task({ id: "t2", title: "Bravo", position: 2 }),
  task({ id: "t3", title: "Charlie", position: 3 }),
];

const aside = () => document.querySelector("aside[data-side-panel]");
const title = () => aside()?.querySelector<HTMLInputElement>("[aria-label=Title]")?.value;
const press = (key: string) =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
const button = (label: string) => aside()!.querySelector<HTMLButtonElement>(`[aria-label='${label}']`)!;

beforeEach(() => {
  mockFetch();
});
afterEach(cleanup);

describe("the progress panel on the shared frame", () => {
  it("renders in the shell slot with breadcrumbs", async () => {
    await render({ tasks, data: data(), url: "/?view=list&task=t1" });
    expect(document.querySelector("[data-side-panel-slot] aside[data-side-panel=task]")).not.toBeNull();
    expect(title()).toBe("Alpha");
  });

  it("keeps side through a page control write", async () => {
    const { router } = await render({ tasks, data: data(), url: "/?side=task:t1" });
    const list = [...document.querySelectorAll<HTMLElement>("[role=tab], button")].find((b) => b.textContent?.trim() === "List");
    await click(list ?? null);
    expect(router.state.location.search).toContain("view=list");
    expect(decodeURIComponent(router.state.location.search)).toContain("side=task:t1");
    expect(aside()).not.toBeNull();
  });

  it("closes on Escape", async () => {
    const { router } = await render({ tasks, data: data(), url: "/?view=list&side=task:t1" });
    press("Escape");
    await flush();
    expect(router.state.location.search).toBe("?view=list");
    expect(aside()).toBeNull();
  });

  it("opens another task through the old ?task= alias without leaving a second writer", async () => {
    const { router } = await render({ tasks, data: data(), url: "/?view=list&task=t1" });
    await click(document.querySelector<HTMLElement>("[data-view=list] tbody tr:nth-of-type(2) button"));
    const search = decodeURIComponent(router.state.location.search);
    expect(search).toContain("side=task:");
    expect(search).not.toContain("task=t1");
  });

  it("steps through the list in row order with j and k, and says where it is", async () => {
    await render({ tasks, data: data(), url: "/?view=list&sprint=all" });
    const rows = [...document.querySelectorAll<HTMLElement>("[data-view=list] tbody tr button")];
    const firstTitle = rows[0]!.textContent!;
    await click(rows[0]!);
    expect(aside()!.textContent).toContain("1 of 3");
    expect(title()).toBe(firstTitle);
    press("j");
    await flush();
    expect(aside()!.textContent).toContain("2 of 3");
    expect(title()).toBe(rows[1]!.textContent);
    expect(button("Previous").disabled).toBe(false);
  });

  it("disables previous on the first task and next on the last", async () => {
    await render({ tasks, data: data(), url: "/?view=list&sprint=all" });
    const rows = [...document.querySelectorAll<HTMLElement>("[data-view=list] tbody tr button")];
    await click(rows[0]!);
    expect(button("Previous").disabled).toBe(true);
    await click(rows[rows.length - 1]!);
    expect(button("Next").disabled).toBe(true);
  });

  it("steps through the board columns in order", async () => {
    await render({ tasks, data: data(), url: "/?task=t1" });
    expect(aside()!.textContent).toMatch(/1 of \d+/);
    await click(button("Next"));
    expect(title()).not.toBe("Alpha");
  });

  it("says Not in this list when a filter drops the open task", async () => {
    const { router } = await render({ tasks, data: data(), url: "/?view=list&sprint=all&task=t1" });
    expect(aside()!.textContent).toMatch(/of 3/);
    await act(async () => {
      await router.navigate("/?view=list&sprint=all&side=task:t1&overdue=1", { replace: true });
    });
    await flush();
    expect(aside()!.textContent).toContain("Not in this list");
    expect(button("Previous").disabled).toBe(true);
    expect(button("Next").disabled).toBe(true);
    expect(title()).toBe("Alpha");
  });

  it("has no previous and next on the timeline", async () => {
    await render({ tasks, data: data(), url: "/?view=timeline&side=task:t1" });
    expect(aside()!.querySelector("[aria-label='Next']")).toBeNull();
  });
});
