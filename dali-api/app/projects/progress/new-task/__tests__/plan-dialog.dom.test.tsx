// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import { boardData, byLabel, cleanup, click, defaultOptions, flush, mockFetch, pick, q, render, sprints, type, type FetchCall } from "../../__tests__/harness";
import { createMoreKey } from "../CreateDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OPTIONS: TaskBoardOptions = {
  ...defaultOptions,
  epics: [
    { id: "e1", title: "Accounts", termIds: [] },
    { id: "e2", title: "Search", termIds: [] },
    { id: "e3", title: "Old", termIds: [], archived: true },
  ],
};

const iso = (ms: number) => new Date(ms).toISOString();
let calls: FetchCall[];
beforeEach(() => {
  window.localStorage.clear();
  calls = mockFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const writes = () => calls.filter((c) => c.method === "POST");
const button = (text: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim().startsWith(text))!;
const createButton = (kind: string) => button(`Create ${kind}`) as HTMLButtonElement;
const epicChip = () => q<HTMLElement>('[role=dialog] button[aria-label="Epic"]');
const chip = () => q<HTMLElement>('[role=dialog] button[aria-label^="Sprints:"]')!;

async function keydown(el: EventTarget, init: KeyboardEventInit) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
  await flush();
}

async function openDialog(kind: "story" | "epic", opts: Parameters<typeof render>[0] = {}) {
  const view = await render({ options: OPTIONS, ...opts });
  await keydown(document.body, { key: kind === "story" ? "S" : "E", shiftKey: true });
  return view;
}

describe("New story dialog", () => {
  it("waits for an epic when none is known, then creates in the picked one", async () => {
    await openDialog("story");
    expect(epicChip()!.textContent).toBe("Pick an epic");
    await type(byLabel<HTMLInputElement>("Story name")!, "Filters");
    expect(createButton("story").disabled).toBe(true);
    await keydown(byLabel("Story name")!, { key: "Enter" });
    expect(writes()).toEqual([]);
    await click(epicChip());
    expect([...document.querySelectorAll("[role=option]")].map((o) => o.textContent)).toEqual(["Accounts", "Search"]);
    await click(epicChip());
    await pick(epicChip(), "Search");
    await click(createButton("story"));
    expect(writes()).toEqual([{ url: "/api/epics/e2/stories", method: "POST", body: { title: "Filters" } }]);
    expect(q("[role=dialog]")).toBeNull();
  });

  it.each(["epic:e1", "story:s1", "task:t1"])("fills in the epic from the open %s", async (side) => {
    await openDialog("story", { url: `/?side=${side}` });
    expect(epicChip()!.textContent).toBe("Accounts");
  });

  it("fills in the only epic", async () => {
    await openDialog("story", { options: { ...OPTIONS, epics: [OPTIONS.epics[1]!, OPTIONS.epics[2]!] } });
    expect(epicChip()!.textContent).toBe("Search");
  });

  it("sends the description and sprints, and can take the sprints off again", async () => {
    await openDialog("story", { url: "/?side=epic:e1" });
    expect(chip().textContent).toBe("No dates");
    await type(byLabel<HTMLInputElement>("Story name")!, " Reset password ");
    await type(q<HTMLTextAreaElement>('[role=dialog] textarea[aria-label="Description"]')!, " As a member ");
    await click(chip());
    await click(button("This sprint"));
    expect(chip().textContent).toBe("Sprint 6");
    await click(chip());
    await click(button("No dates"));
    expect(chip().textContent).toBe("No dates");
    await click(chip());
    await click(button("This sprint"));
    await click(createButton("story"));
    expect(writes()[0]!.body).toEqual({
      title: "Reset password",
      notes: "As a member",
      startsAt: iso(sprints[1]!.startsOn),
      endsAt: iso(sprints[1]!.endsOn),
    });
  });

  it("keeps the epic and clears the name with Create more stories", async () => {
    await openDialog("story", { url: "/?side=epic:e1" });
    await click(q("[role=dialog] input[role=switch]"));
    expect(window.localStorage.getItem(createMoreKey("story"))).toBe("1");
    expect(window.localStorage.getItem(createMoreKey("task"))).toBeNull();
    await type(byLabel<HTMLInputElement>("Story name")!, "One");
    await keydown(byLabel("Story name")!, { key: "Enter" });
    expect(byLabel<HTMLInputElement>("Story name")!.value).toBe("");
    expect(document.activeElement).toBe(byLabel("Story name"));
    expect(epicChip()!.textContent).toBe("Accounts");
  });

  it("offers to open the story it made", async () => {
    const { router } = await openDialog("story", { url: "/?side=epic:e1" });
    await type(byLabel<HTMLInputElement>("Story name")!, "One");
    await keydown(byLabel("Story name")!, { key: "Enter", metaKey: true });
    await click(button("Open"));
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("story:new1");
  });

  it("asks before throwing away a name", async () => {
    await openDialog("story");
    await type(byLabel<HTMLInputElement>("Story name")!, "One");
    await click(byLabel("Close"));
    expect(document.body.textContent).toContain("Discard “One”?");
    expect(byLabel("Story name")).not.toBeNull();
  });

  it("keeps what was typed when saving fails", async () => {
    await openDialog("story", { url: "/?side=epic:e1" });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 400, json: async () => ({ error: "This epic is archived" }) })));
    await type(byLabel<HTMLInputElement>("Story name")!, "One");
    await click(createButton("story"));
    expect(byLabel<HTMLInputElement>("Story name")!.value).toBe("One");
    expect(document.body.textContent).toContain("This epic is archived");
  });

  it("starts an epic when the project has none to put a story in", async () => {
    await openDialog("story", { options: { ...OPTIONS, epics: [OPTIONS.epics[2]!], stories: [] } });
    expect(byLabel("Story name")).toBeNull();
    expect(byLabel("Epic name")).not.toBeNull();
  });
});

describe("New epic dialog", () => {
  it("shows the two sprints it will run for and sends them with the outcome", async () => {
    await openDialog("epic");
    expect(epicChip()).toBeNull();
    expect(chip().textContent).toBe("Sprints 6 – 7");
    await type(byLabel<HTMLInputElement>("Epic name")!, "Payments");
    await type(q<HTMLTextAreaElement>('[role=dialog] textarea[aria-label="Outcome"]')!, "Members get paid on time");
    await click(createButton("epic"));
    expect(writes()).toEqual([
      {
        url: "/api/projects/p1/epics",
        method: "POST",
        body: {
          title: "Payments",
          description: "Members get paid on time",
          startsAt: iso(sprints[1]!.startsOn),
          endsAt: iso(sprints[2]!.endsOn),
        },
      },
    ]);
  });

  it("sends empty dates when the sprints are taken off, so the server doesn't fill them in", async () => {
    await openDialog("epic");
    await click(chip());
    await click(button("No dates"));
    await type(byLabel<HTMLInputElement>("Epic name")!, "Someday");
    await click(createButton("epic"));
    expect(writes()[0]!.body).toEqual({ title: "Someday", startsAt: null, endsAt: null });
  });

  it("has no sprint chip and leaves dates to the server on a board without sprints", async () => {
    await openDialog("epic", { data: { ...boardData(), terms: [] } });
    expect(chip()).toBeNull();
    await type(byLabel<HTMLInputElement>("Epic name")!, "Payments");
    await click(createButton("epic"));
    expect(writes()[0]!.body).toEqual({ title: "Payments" });
  });
});
