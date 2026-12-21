// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { ProgressTimelineData } from "../types";
import type { BoardKind } from "../types";
import { createRoot } from "react-dom/client";
import { FeatureFlagsProvider } from "~/components/FeatureFlags";
import { ProgressProvider } from "../context";
import { NewTaskButton } from "../NewTaskButton";
import { NewTaskProvider } from "../new-task";
import { boardData, byLabel, cleanup, click, defaultOptions, flush, mockFetch, q, render, setValue } from "./harness";
import { clearCreateRequest } from "../timeline/planning";
import { DISPLAY_STORAGE_PREFIX, defaultDisplayPrefs } from "../state";
import type { TaskBoardOptions } from "~/projects/lib/task-board";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ON = { "epic-story-management": true };
const STORY_DAY = "2026-10-26T00:00:00.000Z";

const TIMELINE: ProgressTimelineData = {
  epics: [
    {
      id: "e1",
      title: "Accounts",
      startsAt: null,
      endsAt: null,
      stories: [
        { id: "s1", title: "Login story", startsAt: STORY_DAY, endsAt: STORY_DAY, tasks: [] },
        { id: "s2", title: "Logout story", startsAt: STORY_DAY, endsAt: STORY_DAY, tasks: [] },
      ],
      tasks: [],
    },
    { id: "e2", title: "Search", startsAt: null, endsAt: null, stories: [], tasks: [] },
  ],
  terms: [
    { code: "26S", startsAt: "2026-03-30T00:00:00.000Z", endsAt: "2026-06-10T00:00:00.000Z" },
    { code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-11-24T00:00:00.000Z" },
  ],
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  clearCreateRequest();
  vi.unstubAllGlobals();
});

const OPTIONS: TaskBoardOptions = {
  ...defaultOptions,
  epics: [
    { id: "e1", title: "Accounts", termIds: [] },
    { id: "e2", title: "Search", termIds: [] },
  ],
  stories: [
    { id: "s1", title: "Login story", epicId: "e1" },
    { id: "s9", title: "Old story", epicId: "e1", archived: true },
    { id: "s3", title: "Hidden story", epicId: "e1" },
    { id: "s2", title: "Logout story", epicId: "e1" },
  ],
};

async function mount(
  opts: {
    url?: string;
    flags?: Record<string, boolean>;
    kind?: BoardKind;
    canEdit?: boolean;
    timeline?: ProgressTimelineData;
    responses?: Record<string, unknown>;
  } = {},
) {
  const calls = mockFetch(opts.responses);
  const result = await render({
    url: opts.url ?? "/",
    flags: opts.flags ?? ON,
    kind: opts.kind,
    canEdit: opts.canEdit,
    timeline: opts.timeline ?? TIMELINE,
    options: OPTIONS,
  });
  return { calls, ...result };
}

function storePlanMode() {
  window.localStorage.setItem(
    `${DISPLAY_STORAGE_PREFIX}p1`,
    JSON.stringify({ ...defaultDisplayPrefs("Standard"), listMode: "plan" }),
  );
}

function button(text: string): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === text) ?? null;
}

function menuItem(text: string): HTMLElement {
  const el = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((m) => m.textContent?.startsWith(text));
  if (!el) throw new Error(`no item ${text}`);
  return el;
}

async function press(key: string, target: EventTarget = document.body) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey: true, bubbles: true, cancelable: true }));
  });
  await flush();
}

async function enter(input: HTMLInputElement, value: string) {
  await act(async () => {
    input.focus();
    setValue(input, value);
  });
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await flush();
}

async function openRowMenu(id: string) {
  await click(q(`[data-label="${id}"] [aria-label="More"]`));
}

const posts = (calls: { url: string; method: string; body: unknown }[]) => calls.filter((c) => c.method !== "GET");

describe("New task split button", () => {
  it("stays a single New task button with the flag off, and the timeline adds nothing", async () => {
    const { router } = await mount({ flags: {} });
    expect(q("[data-new-split]")).toBeNull();
    expect(button("New taskC")).not.toBeNull();
    await press("E");
    expect(router.state.location.search).toBe("");
    await router.navigate("/?view=timeline");
    await flush();
    expect(q("[data-new-epic]")).toBeNull();
  });

  it.each(["CoreBoard", "EducationBoard"] as const)("adds nothing on the %s", async (kind) => {
    await mount({ kind });
    expect(q("[data-new-split]")).toBeNull();
    expect(button("New taskC")).not.toBeNull();
  });

  it("keeps Add alum on the alumni outreach board", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <FeatureFlagsProvider flags={ON}>
          <ProgressProvider
            value={{ data: boardData("AlumniOutreach"), tasks: [], options: defaultOptions, canEdit: true, currentUserId: "u1", currentUserName: "Ada", timeline: null }}
          >
            <NewTaskProvider>
              <NewTaskButton />
            </NewTaskProvider>
          </ProgressProvider>
        </FeatureFlagsProvider>,
      );
    });
    expect(q("[data-new-split]")).toBeNull();
    expect(button("Add alumC")).not.toBeNull();
    act(() => root.unmount());
  });

  it("splits into New task and a caret menu with Task, Story and Epic", async () => {
    await mount();
    expect(q("[data-new-split]")).not.toBeNull();
    await click(byLabel("More to create"));
    const items = [...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent);
    expect(items).toEqual(["Task", "Story⇧S", "Epic⇧E"]);
    await click(menuItem("Task"));
    expect(q("[role=dialog]")).not.toBeNull();
  });

  it("opens the New epic row on the timeline from the menu", async () => {
    const { router } = await mount();
    await click(byLabel("More to create"));
    await click(menuItem("Epic"));
    expect(router.state.location.search).toContain("view=timeline");
    expect(document.activeElement).toBe(byLabel("New epic"));
  });

  it("asks which epic on Shift+S from the board when nothing is open", async () => {
    const { router } = await mount();
    await press("S");
    expect(router.state.location.search).toContain("view=timeline");
    expect(q("[data-add-story]")).toBeNull();
    expect(q("[data-pick-story]")).not.toBeNull();
    expect(byLabel("Epic")).not.toBeNull();
  });

  it("keeps Plan list in place for Shift+E and opens its New epic row", async () => {
    storePlanMode();
    const { router } = await mount({ url: "/?view=list" });
    await press("E");
    expect(router.state.location.search).toBe("?view=list");
    expect(document.activeElement).toBe(byLabel("Epic name"));
  });

  it("opens the Add story row of the open story's epic in Plan list", async () => {
    storePlanMode();
    const { router } = await mount({ url: "/?view=list&side=story:s1" });
    await press("S");
    expect(router.state.location.search).toContain("view=list");
    expect(document.activeElement).toBe(byLabel("Story name in Accounts"));
    expect(q("[data-pick-story]")).toBeNull();
  });

  it("asks which epic in Plan list when nothing is open", async () => {
    storePlanMode();
    const { router } = await mount({ url: "/?view=list" });
    await press("S");
    expect(router.state.location.search).toBe("?view=list");
    expect(q("[data-pick-story]")).not.toBeNull();
    expect(byLabel("Epic")).not.toBeNull();
  });

  it("ignores Shift+E while typing in a field", async () => {
    const { router } = await mount({ url: "/?view=timeline" });
    await press("S");
    const field = byLabel<HTMLInputElement>("New story")!;
    await press("E", field);
    expect(byLabel("New epic")).toBeNull();
    expect(router.state.location.search).toContain("view=timeline");
  });

  it("registers no shortcuts for viewers", async () => {
    await mount({ canEdit: false });
    await press("E");
    expect(byLabel("New epic")).toBeNull();
  });
});

describe("Timeline planning writes", () => {
  it("posts a new epic with only its name", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await click(button("New epic"));
    await enter(byLabel<HTMLInputElement>("New epic")!, "Payments");
    expect(posts(calls)).toEqual([{ url: "/api/projects/p1/epics", method: "POST", body: { title: "Payments" } }]);
  });

  it("posts a new story to its epic from the inline row", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await click(q('[data-label="e2"] [aria-label="Add story"]'));
    await enter(byLabel<HTMLInputElement>("New story")!, "Filters");
    expect(posts(calls)).toEqual([{ url: "/api/epics/e2/stories", method: "POST", body: { title: "Filters" } }]);
  });

  it("renames an epic", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await openRowMenu("e2");
    await click(menuItem("Rename"));
    await enter(byLabel<HTMLInputElement>("Rename Search")!, "Find");
    expect(posts(calls)).toEqual([{ url: "/api/epics/e2", method: "POST", body: { title: "Find" } }]);
  });

  it("reorders with the full epic order", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await openRowMenu("e2");
    await click(menuItem("Move up"));
    expect(posts(calls)).toEqual([{ url: "/api/projects/p1/epics/reorder", method: "POST", body: { epicIds: ["e2", "e1"] } }]);
  });

  it("reorders stories inside their epic, sending every unarchived story including ones not on the timeline", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await click(byLabel("Expand Accounts"));
    await openRowMenu("s1");
    await click(menuItem("Move down"));
    expect(posts(calls)).toEqual([{ url: "/api/epics/e1/stories/reorder", method: "POST", body: { ids: ["s3", "s2", "s1"] } }]);
  });

  it("moves a story up past a story hidden from the timeline", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await click(byLabel("Expand Accounts"));
    await openRowMenu("s2");
    await click(menuItem("Move up"));
    expect(posts(calls)).toEqual([{ url: "/api/epics/e1/stories/reorder", method: "POST", body: { ids: ["s2", "s1", "s3"] } }]);
  });

  it("moves a story to another epic", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await click(byLabel("Expand Accounts"));
    await openRowMenu("s1");
    await click(menuItem("Move to epic"));
    const sub = q('[data-menu-sub][aria-label="Move to epic"]')!;
    await click([...sub.querySelectorAll("[role=menuitem]")].find((m) => m.textContent === "Search")!);
    expect(posts(calls)).toEqual([{ url: "/api/stories/s1", method: "POST", body: { epicId: "e2" } }]);
  });

  it("archives a story with an Undo that restores it", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await click(byLabel("Expand Accounts"));
    await openRowMenu("s1");
    await click(menuItem("Archive story"));
    expect(document.body.textContent).toContain("Story archived.");
    await click(button("Undo"));
    expect(posts(calls)).toEqual([
      { url: "/api/stories/s1", method: "POST", body: { archived: true } },
      { url: "/api/stories/s1", method: "POST", body: { archived: false } },
    ]);
  });

  it("confirms an epic delete with its story count before deleting", async () => {
    const { calls } = await mount({ url: "/?view=timeline" });
    await openRowMenu("e1");
    await click(menuItem("Delete epic"));
    const dialog = q("[role=dialog]")!;
    expect(dialog.textContent).toContain('Delete "Accounts"?');
    expect(dialog.textContent).toContain("Deletes its 4 stories. 2 tasks stay.");
    expect(posts(calls)).toEqual([]);
    await click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Delete")!);
    expect(posts(calls)).toEqual([{ url: "/api/epics/e1", method: "DELETE", body: undefined }]);
  });

  it("opens a story's task composer from Add task", async () => {
    await mount({ url: "/?view=timeline" });
    await click(byLabel("Expand Accounts"));
    await openRowMenu("s2");
    await click(menuItem("Add task"));
    expect(q("[role=dialog]")).not.toBeNull();
  });
});

describe("Timeline empty state", () => {
  const empty = { ...TIMELINE, epics: [] };
  const CARRYOVER = "GET /api/projects/p1/epics/carryover";
  const carryoverGets = (calls: { url: string; method: string }[]) =>
    calls.filter((c) => c.method === "GET" && c.url === "/api/projects/p1/epics/carryover");
  const leftover = { sourceTerm: "26S", targetTerm: "26F", epics: [{ id: "e9", title: "Old", startWeek: 1, endWeek: 2, openStories: 1, openTasks: 1 }] };

  it("offers New epic and Bring over on today's term, naming the term the epics come from", async () => {
    await mount({ url: "/?view=timeline", timeline: empty, responses: { [CARRYOVER]: leftover } });
    expect(document.body.textContent).toContain("No epics this term");
    expect(document.body.textContent).toContain("Plan this term's epics, or bring over the ones 26S didn't finish.");
    expect(button("New epic")).not.toBeNull();
    await click(button("Bring over unfinished epics"));
    expect(q("[role=dialog]")).not.toBeNull();
  });

  it("leaves the term name out when the server sends none", async () => {
    await mount({ url: "/?view=timeline", timeline: empty, responses: { [CARRYOVER]: { ...leftover, sourceTerm: null } } });
    expect(document.body.textContent).toContain("Plan this term's epics, or bring over unfinished ones from an earlier term.");
    expect(button("Bring over unfinished epics")).not.toBeNull();
  });

  it("hides Bring over when there is nothing to bring over", async () => {
    await mount({ url: "/?view=timeline", timeline: empty, responses: { [CARRYOVER]: { ...leftover, epics: [] } } });
    expect(document.body.textContent).toContain("Plan this term's epics.");
    expect(document.body.textContent).not.toContain("bring over");
    expect(button("Bring over unfinished epics")).toBeNull();
    expect(button("New epic")).not.toBeNull();
  });

  it("hides Bring over on a term other than today's and never asks the server", async () => {
    const { calls } = await mount({ url: "/?view=timeline&term=26S", timeline: empty, responses: { [CARRYOVER]: leftover } });
    expect(document.body.textContent).toContain("No epics this term");
    expect(button("Bring over unfinished epics")).toBeNull();
    expect(button("New epic")).not.toBeNull();
    expect(carryoverGets(calls)).toEqual([]);
  });

  it("only asks the server once the empty state shows", async () => {
    const { calls } = await mount({ url: "/?view=timeline", responses: { [CARRYOVER]: leftover } });
    expect(carryoverGets(calls)).toEqual([]);
  });

  it("shows viewers the plain text and no buttons, without asking the server", async () => {
    const { calls } = await mount({ url: "/?view=timeline", timeline: empty, canEdit: false, responses: { [CARRYOVER]: leftover } });
    expect(document.body.textContent).toContain("No epics this term");
    expect(document.body.textContent).toContain("Epics and their stories appear here once the team plans them.");
    expect(document.body.textContent).not.toContain("Plan this term's epics");
    expect(button("New epic")).toBeNull();
    expect(button("Bring over unfinished epics")).toBeNull();
    expect(carryoverGets(calls)).toEqual([]);
  });

  it("keeps today's empty state with the flag off", async () => {
    const { calls } = await mount({ url: "/?view=timeline", timeline: empty, flags: {}, responses: { [CARRYOVER]: leftover } });
    expect(document.body.textContent).toContain("No epics yet");
    expect(button("New epic")).toBeNull();
    expect(carryoverGets(calls)).toEqual([]);
  });
});
