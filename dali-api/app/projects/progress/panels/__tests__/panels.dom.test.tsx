// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  blur,
  boardData,
  byLabel,
  click,
  cleanup,
  defaultOptions,
  defaultTasks,
  flush,
  mockFetch,
  pick,
  q,
  render,
  task,
  type,
  type FetchCall,
} from "../../__tests__/harness";
import { dotOf, menuDots } from "../../__tests__/status-dots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const storyDetail = {
  id: "s1",
  title: "Login story",
  notes: null,
  priority: null,
  checklist: [{ text: "Works offline", done: false }],
  statusOverride: null,
  epicId: "e1",
  epicTitle: "Accounts",
};

let calls: FetchCall[];
beforeEach(() => {
  calls = mockFetch({
    "GET /api/stories/s1": storyDetail,
    "GET /api/epics/e1": { id: "e1", title: "Accounts", description: "Old epic", statusOverride: "Done" },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fieldButton = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("[aria-label='Add a field'] button")].find((b) => b.textContent === label);

const startsField = () => q("[data-panel-body=task] [aria-label^='Starts:']");

const taskMenu = () => q("[data-side-panel=task] [aria-label='More actions']");
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((o) => o.textContent?.trim() === label);

const writes = () => calls.filter((c) => c.method !== "GET" && !c.url.endsWith("/view"));

describe("TaskPanel autosave", () => {
  it("saves the title on blur and skips an unchanged or empty title", async () => {
    await render({ url: "/?side=task:t1" });
    const title = byLabel<HTMLInputElement>("Title")!;
    expect(title.value).toBe("Wire the thing");
    await type(title, "Renamed");
    await blur(title);
    expect(writes()).toEqual([{ url: "/api/tasks/t1", method: "PATCH", body: { title: "Renamed" } }]);
    calls.length = 0;
    await type(title, "   ");
    await blur(title);
    expect(writes()).toEqual([]);
    expect(title.value).toBe("Wire the thing");
  });

  it("wraps the title, saving on Enter and reverting on Escape", async () => {
    await render({ url: "/?side=task:t1" });
    const title = byLabel<HTMLTextAreaElement>("Title")!;
    expect(title.tagName).toBe("TEXTAREA");
    const press = (key: string) =>
      act(async () => {
        title.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      });
    await type(title, "Dropped");
    await press("Escape");
    expect(writes()).toEqual([]);
    expect(title.value).toBe("Wire the thing");
    await type(title, "Two\nlines");
    await press("Enter");
    expect(writes()).toEqual([{ url: "/api/tasks/t1", method: "PATCH", body: { title: "Two lines" } }]);
  });

  it("saves the description on blur and clears it to null", async () => {
    await render({ url: "/?side=task:t1" });
    const desc = byLabel<HTMLTextAreaElement>("Description")!;
    expect(desc.value).toBe("Old text");
    await type(desc, "New text");
    await blur(desc);
    expect(writes()).toEqual([{ url: "/api/tasks/t1", method: "PATCH", body: { description: "New text" } }]);
    calls.length = 0;
    await type(desc, "  ");
    await blur(desc);
    expect(writes()).toEqual([{ url: "/api/tasks/t1", method: "PATCH", body: { description: null } }]);
  });

  it("saves checklist changes immediately", async () => {
    await render({ url: "/?side=task:t1" });
    const add = byLabel<HTMLInputElement>("Add checklist item")!;
    await type(add, "Second");
    await act2(() => add.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(writes()).toEqual([
      {
        url: "/api/tasks/t1",
        method: "PATCH",
        body: { checklist: [{ text: "First", done: false }, { text: "Second", done: false }] },
      },
    ]);
    calls.length = 0;
    await click(q("[data-panel-body=task] input[type=checkbox]"));
    expect(writes()[0]!.body).toEqual({ checklist: [{ text: "First", done: true }] });
  });

  it("moves the task through the move endpoint when the status changes", async () => {
    await render({ url: "/?side=task:t1" });
    await pick(byLabel("Status"), "In review");
    expect(writes()).toEqual([{ url: "/api/tasks/t1/move", method: "POST", body: { status: "InReview" } }]);
  });

  it("shows each status's color in the status menu", async () => {
    await render({ url: "/?side=task:t1" });
    await click(byLabel("Status"));
    expect(menuDots()).toEqual({
      Backlog: "unset",
      "To do": "queued",
      "In progress": "active",
      "In review": "waiting",
      Done: "done",
      Cancelled: "stopped",
    });
  });

  it("toasts the auto-assignment from a status change and undoes it", async () => {
    calls = mockFetch({
      "POST /api/tasks/t1/move": { ok: true, autoAssignedUserId: "u1" },
      "GET /api/stories/s1": storyDetail,
    });
    await render({ url: "/?side=task:t1" });
    await pick(byLabel("Status"), "In review");
    await flush();
    expect(document.body.textContent).toContain("is now assigned to you.");
    const undo = [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Undo")!;
    await click(undo);
    await flush();
    expect(writes().at(-1)).toEqual({ url: "/api/tasks/t1", method: "PATCH", body: { assigneeIds: [] } });
  });

  it("writes the sprint as a day and clears it with No sprint", async () => {
    await render({ url: "/?side=task:t1" });
    await pick(q("[data-panel-body=task] [aria-label=Sprint]"), "No sprint");
    expect(writes()).toEqual([{ url: "/api/tasks/t1", method: "PATCH", body: { sprintStartsOn: null } }]);
  });

  it("sets story and epic together from the Part of picker", async () => {
    await render({ url: "/?side=task:t2", tasks: [task({ id: "t2", title: "Loose" }), ...defaultTasks.slice(0, 1)] });
    expect(byLabel("Part of")!.textContent).toBe("Add to an epic");
    await pick(byLabel("Part of"), "Login story");
    expect(writes()).toEqual([{ url: "/api/tasks/t2", method: "PATCH", body: { storyId: "s1", epicId: "e1" } }]);
  });

  it("saves assignees as a full set", async () => {
    await render({ url: "/?side=task:t1" });
    await pick(byLabel("Assignees"), "Ada Lovelace");
    expect(writes()).toEqual([{ url: "/api/tasks/t1", method: "PATCH", body: { assigneeIds: ["u1"] } }]);
  });

  it("saves the deadline as a due date", async () => {
    await render({ url: "/?side=task:t1" });
    await click(q("[aria-label^='Deadline:']"));
    const suggestion = [...document.querySelectorAll<HTMLElement>("[aria-label='Deadline suggestions'] button")][0]!;
    await click(suggestion);
    const call = writes()[0]!;
    expect(call.url).toBe("/api/tasks/t1");
    expect(Object.keys(call.body as object)).toEqual(["dueAt", "dueAtDefault"]);
    expect((call.body as { dueAtDefault: boolean }).dueAtDefault).toBe(true);
  });

  it("opens the story from the breadcrumb", async () => {
    const { router } = await render({ url: "/?side=task:t1" });
    const crumbs = [...document.querySelectorAll<HTMLElement>("[data-side-panel=task] nav[aria-label=Breadcrumb] button")];
    expect(crumbs.map((c) => c.textContent)).toEqual(["Accounts", "Login story"]);
    await click(crumbs[1]!);
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("story:s1");
  });

  it("shows the story under Part of", async () => {
    await render({ url: "/?side=task:t1" });
    expect(byLabel("Part of")!.textContent).toBe("Login story");
  });

  it("tags the parent under Part of when its epic is archived", async () => {
    const archived = {
      ...defaultOptions,
      epics: [{ id: "e1", title: "Accounts", termIds: [], archived: true }],
      stories: [{ id: "s1", title: "Login story", epicId: "e1", archived: true }],
    } as unknown as typeof defaultOptions;
    await render({ url: "/?side=task:t1", options: archived });
    expect(byLabel("Part of")!.textContent).toBe("Login storyArchived");
  });

  it("tags an epic-only task's archived epic under Part of", async () => {
    const archived = {
      ...defaultOptions,
      epics: [{ id: "e1", title: "Accounts", termIds: [], archived: true }],
    } as unknown as typeof defaultOptions;
    await render({ url: "/?side=task:t3", tasks: [task({ id: "t3", title: "Epic only", epicId: "e1" })], options: archived });
    expect(byLabel("Part of")!.textContent).toBe("AccountsArchived");
  });

  it("shows an epic-only task's epic under Part of", async () => {
    await render({ url: "/?side=task:t3", tasks: [task({ id: "t3", title: "Epic only", epicId: "e1" })] });
    expect(byLabel("Part of")!.textContent).toBe("Accounts");
  });

  it("adds an unset field from its button and drops the button", async () => {
    await render({ url: "/?side=task:t1" });
    expect(startsField()).toBeNull();
    expect(byLabel("Domain")).toBeNull();
    await click(fieldButton("Start date")!);
    expect(startsField()).not.toBeNull();
    expect(fieldButton("Start date")).toBeUndefined();
    await click(fieldButton("Domain")!);
    expect(byLabel("Domain")).not.toBeNull();
  });

  it("always shows Blocked by, asking for one when nothing blocks the task", async () => {
    await render({ url: "/?side=task:t1", tasks: [...defaultTasks, task({ id: "t3", title: "Another" })] });
    expect(byLabel("Blocked by")!.textContent).toBe("Add blocker");
    expect(fieldButton("Blocked by")).toBeUndefined();
    expect(q("[data-side-panel=task]")!.textContent).not.toContain("Not blocked");
  });

  it("marks each blocker with its own status and names what waits on the task", async () => {
    await render({
      url: "/?side=task:t4",
      tasks: [
        task({ id: "t4", title: "Launch", dependsOn: ["b1", "b2", "b3"] }),
        task({ id: "b1", title: "Copy", status: "Todo" }),
        task({ id: "b2", title: "Review", status: "InReview" }),
        task({ id: "b3", title: "Setup", status: "Done" }),
        task({ id: "t5", title: "Party", status: "Backlog", dependsOn: ["t4"] }),
      ],
    });
    const blockers = [...document.querySelectorAll("[data-blocker]")];
    expect(Object.fromEntries(blockers.map((b) => [b.textContent, dotOf(b)]))).toEqual({
      Copy: "queued",
      Review: "waiting",
      Setup: "done",
    });
    expect(blockers.filter((b) => b.querySelector(".text-muted-foreground")).map((b) => b.textContent)).toEqual(["Setup"]);
    expect(q("[data-panel-body=task]")!.textContent).toContain("BlocksParty");
  });

  it("shows fields that are already set without their add button", async () => {
    await render({
      url: "/?side=task:t4",
      tasks: [task({ id: "t4", title: "Set up", startsAt: "2026-10-01T00:00:00.000Z", dependsOn: ["t1"], domain: { id: "d1", name: "Design" } }), ...defaultTasks.slice(0, 1)],
    });
    expect(startsField()).not.toBeNull();
    expect(byLabel("Blocked by")).not.toBeNull();
    expect(byLabel("Domain")).not.toBeNull();
    expect(fieldButton("Start date")).toBeUndefined();
    expect(fieldButton("Blocked by")).toBeUndefined();
    expect(fieldButton("GitHub")).toBeUndefined();
  });

  it("offers GitHub only on a project board with a repo, and always shows an existing issue", async () => {
    const options = { ...defaultOptions, repoUrls: ["dali-lab/x"] };
    await render({ url: "/?side=task:t1", options });
    expect(fieldButton("GitHub")).toBeDefined();
    cleanup();
    for (const kind of ["CoreBoard", "EducationBoard"] as const) {
      await render({ kind, url: "/?side=task:t1", options });
      expect(fieldButton("GitHub")).toBeUndefined();
      cleanup();
    }
    await render({ kind: "CoreBoard", url: "/?side=task:t9", tasks: [task({ id: "t9", githubIssueNumber: 12 })] });
    expect(q("[data-panel-body=task]")!.textContent).toContain("Issue #12");
  });

  it("shows the sprint with its dates and the carried-over chip", async () => {
    const data = boardData();
    data.taskFields.t1 = { ...data.taskFields.t1!, carryCount: 1 };
    await render({ url: "/?side=task:t1", data });
    expect(q("[data-panel-body=task] [aria-label=Sprint]")!.textContent).toMatch(/^Sprint 6 \w+ \d+ – \w+ \d+$/);
    expect(q("[data-panel-body=task]")!.textContent).toContain("From sprint 5");
  });

  it("posts a comment to the task thread", async () => {
    calls = mockFetch({ "POST /api/tasks/t1/comments": { id: "c1", body: "Looks good", createdAt: "2026-10-02T00:00:00.000Z", author: { id: "u1", name: "Ada", photoUrl: null } } });
    await render({ url: "/?side=task:t1" });
    await type(byLabel<HTMLTextAreaElement>("Write a comment")!, "Looks good");
    await click([...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === "Comment")!);
    expect(writes()).toEqual([{ url: "/api/tasks/t1/comments", method: "POST", body: { body: "Looks good" } }]);
    expect(q("[data-panel-body=task]")!.textContent).toContain("Looks good");
  });

  it("is read-only for viewers", async () => {
    await render({ url: "/?side=task:t1", canEdit: false });
    expect(byLabel<HTMLInputElement>("Title")!.disabled).toBe(true);
    expect(q("[data-panel-body=task] [role=group][aria-label='Add a field']")).toBeNull();
    expect(byLabel("Add checklist item")).toBeNull();
    expect(byLabel("Write a comment")).toBeNull();
    await click(taskMenu());
    expect(menuItem("Delete task")).toBeUndefined();
    expect(byLabel("Assignees")!.textContent).toBe("None");
  });

  it("deletes the task from its menu, once asked", async () => {
    const { router } = await render({ url: "/?side=task:t1" });
    expect([...document.querySelectorAll("[data-panel-body=task] button")].some((b) => b.textContent === "Delete task")).toBe(false);
    await click(taskMenu());
    await click(menuItem("Delete task")!);
    expect(writes()).toEqual([]);
    await click([...document.querySelectorAll<HTMLElement>("[role=alertdialog] button, [role=dialog] button")].find((b) => b.textContent === "Delete")!);
    await flush();
    expect(writes()).toEqual([{ url: "/api/tasks/t1", method: "DELETE", body: undefined }]);
    expect(new URLSearchParams(router.state.location.search).get("side")).toBeNull();
  });

  it("says who made the task in the line above its comments", async () => {
    await render({ url: "/?side=task:t1" });
    expect(q("[data-panel-body=task]")!.textContent).toMatch(/Created by Ada Lovelace .+\. No comments yet\./);
  });

  it("hides parent and domain on the Core board", async () => {
    await render({ url: "/?side=task:t1", kind: "CoreBoard" });
    expect(byLabel("Part of")).toBeNull();
    expect(fieldButton("Domain")).toBeUndefined();
    await click(fieldButton("Start date")!);
    expect(startsField()).not.toBeNull();
  });

  it("opens the task's own board when it is not on this one", async () => {
    calls = mockFetch({ "GET /api/tasks/zz": { projectId: "p9", projectKind: "Standard" } });
    const { router } = await render({ url: "/?task=zz" });
    await flush();
    expect(router.state.location.pathname).toBe("/projects/p9");
    expect(router.state.location.search).toBe("?tab=progress&side=task:zz");
  });

  it("reloads this board when it has not listed the task yet", async () => {
    calls = mockFetch({ "GET /api/tasks/fresh": { projectId: "p1", projectKind: "Standard" } });
    let loads = 0;
    await render({
      url: "/?side=task:fresh",
      tasks: () => (++loads === 1 ? defaultTasks : [...defaultTasks, task({ id: "fresh", title: "Just added" })]),
    });
    await flush();
    await flush();
    expect(byLabel<HTMLTextAreaElement>("Title")!.value).toBe("Just added");
    expect(loads).toBe(2);
  });

  it("stops after one reload when this board never lists the task", async () => {
    calls = mockFetch({ "GET /api/tasks/fresh": { projectId: "p1", projectKind: "Standard" } });
    let loads = 0;
    await render({ url: "/?side=task:fresh", tasks: () => (loads++, defaultTasks) });
    await flush();
    await flush();
    expect(q("[data-side-panel=task]")!.textContent).toContain("This task is not on this board.");
    expect(loads).toBe(2);
  });

  it("says so when the task cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 403, json: async () => ({}) }) as Response));
    await render({ url: "/?task=zz" });
    await flush();
    expect(q("[data-side-panel=task]")!.textContent).toContain("This task is not on this board.");
  });
});

describe("TaskPanel pickers", () => {
  const optionTexts = () => [...document.querySelectorAll("[role=option]")].map((o) => o.textContent);

  it("lists this sprint and next sprint before No sprint and the other sprints", async () => {
    await render({ url: "/?side=task:t1" });
    await click(q("[data-panel-body=task] [aria-label=Sprint]"));
    expect(optionTexts()).toEqual([
      "This sprintSprint 6 · Nov 2 – Nov 8",
      "Next sprintSprint 7 · Nov 9 – Nov 15",
      "No sprint",
      "Sprint 5Oct 26 – Nov 1",
    ]);
  });

  it("searches the Part of picker by story or epic name", async () => {
    await render({ url: "/?side=task:t1" });
    await click(byLabel("Part of"));
    const search = q<HTMLInputElement>("input[aria-label='Search epics and stories']")!;
    expect(search).not.toBeNull();
    await type(search, "accounts");
    expect(optionTexts()).toEqual(["AccountsEpic", "Login storyStory in Accounts"]);
    await type(search, "login");
    expect(optionTexts()).toEqual(["Login storyStory in Accounts"]);
  });

  it("offers Today, the next sprint and the blocker's end for the start date", async () => {
    const blocker = task({ id: "b1", title: "Design review", status: "InProgress", dueAt: "2026-11-10T00:00:00.000Z" });
    await render({
      url: "/?side=task:t4",
      tasks: [task({ id: "t4", title: "Build", startsAt: "2026-10-01T00:00:00.000Z", dependsOn: ["b1"] }), blocker],
    });
    await click(startsField());
    const rows = [...document.querySelectorAll("[aria-label='Start suggestions'] button")].map((b) => b.textContent);
    expect(rows).toEqual(["TodayNov 3", "Start of next sprintNov 9", 'After "Design review" is doneNov 11']);
  });

  it("writes the picked start suggestion as a day", async () => {
    await render({ url: "/?side=task:t1" });
    await click(fieldButton("Start date")!);
    await click(startsField());
    await click(document.querySelectorAll("[aria-label='Start suggestions'] button")[1]!);
    expect(writes()).toEqual([{ url: "/api/tasks/t1", method: "PATCH", body: { startsAt: "2026-11-09T00:00:00.000Z" } }]);
  });

  it("clears the start date", async () => {
    await render({
      url: "/?side=task:t4",
      tasks: [task({ id: "t4", title: "Build", startsAt: "2026-10-01T00:00:00.000Z" })],
    });
    await click(startsField());
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Clear start date")!);
    expect(writes()).toEqual([{ url: "/api/tasks/t4", method: "PATCH", body: { startsAt: null } }]);
  });

  it("opens a calendar from Other date", async () => {
    await render({ url: "/?side=task:t1" });
    await click(fieldButton("Start date")!);
    await click(startsField());
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Other date…")!);
    expect(document.querySelector("[aria-label='Next month']")).not.toBeNull();
  });

  it("orders Blocked by with the same story first and hides finished tasks", async () => {
    const tasks = [
      task({ id: "t1", title: "Mine", storyId: "s1", epicId: "e1" }),
      task({ id: "a", title: "Elsewhere" }),
      task({ id: "b", title: "Same epic", epicId: "e1" }),
      task({ id: "c", title: "Same story", storyId: "s1", epicId: "e1" }),
      task({ id: "d", title: "Finished", storyId: "s1", epicId: "e1", status: "Done" }),
    ];
    await render({ url: "/?side=task:t1", tasks });
    await click(byLabel("Blocked by"));
    expect(optionTexts().map((t) => t!.replace(/In this (story|epic)$/, ""))).toEqual(["Same story", "Same epic", "Elsewhere"]);
  });

  it("keeps a finished blocker that is already selected", async () => {
    const tasks = [
      task({ id: "t1", title: "Mine", storyId: "s1", epicId: "e1", dependsOn: ["d"] }),
      task({ id: "d", title: "Finished", status: "Done" }),
    ];
    await render({ url: "/?side=task:t1", tasks });
    await click(byLabel("Blocked by"));
    expect(optionTexts()).toEqual(["Finished"]);
  });
});

describe("StoryPanel", () => {
  it("shows the kicker, computed status, sprint range, progress and the description prompt", async () => {
    await render({ url: "/?side=story:s1" });
    const panel = q("[data-panel-body=story]")!;
    expect(panel.textContent!.startsWith("Story")).toBe(true);
    expect(panel.textContent).not.toContain("From its tasks.");
    expect(panel.textContent).not.toContain("A PM can set it by hand");
    expect(panel.textContent).toContain("Sprint 6 to 7");
    expect(panel.textContent).toContain("1 of 2 tasks done");
    const desc = byLabel<HTMLTextAreaElement>("Description")!;
    expect(desc.value).toBe("");
    expect(desc.placeholder).toBe("As a \nI want to \nso that ");
    expect(panel.textContent).toContain("Works offline");
  });

  it("does not write the prompt into an empty story when the description is focused and left", async () => {
    await render({ url: "/?side=story:s1" });
    const desc = byLabel<HTMLTextAreaElement>("Description")!;
    desc.focus();
    await blur(desc);
    expect(desc.value).toBe("");
    expect(writes()).toEqual([]);
  });

  it.each([
    ["story:s1", "Status: In progress", "active"],
    ["epic:e1", "Status: Done", "done"],
  ])("shows status colors on the %s status button and menu, with none for From its tasks", async (side, label, dot) => {
    await render({ url: `/?side=${side}` });
    const trigger = q(`[aria-label='${label}']`);
    expect(dotOf(trigger)).toBe(dot);
    await click(trigger);
    expect(menuDots()).toEqual({
      "From its tasks": null,
      Backlog: "unset",
      "To do": "queued",
      "In progress": "active",
      "In review": "waiting",
      Done: "done",
      Cancelled: "stopped",
    });
  });

  it("sets and clears the status override", async () => {
    await render({ url: "/?side=story:s1" });
    await pick(q("[aria-label='Status: In progress']"), "Done");
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { statusOverride: "Done" } }]);
    calls.length = 0;
    await pick(q("[aria-label='Status: In progress']"), "From its tasks");
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { statusOverride: null } }]);
  });

  it("colors the status of each task in a story", async () => {
    await render({ url: "/?side=story:s1" });
    const rows = [...document.querySelectorAll("li")].filter((li) => /thing|Second task/.test(li.textContent ?? ""));
    expect(rows.map(dotOf)).toEqual(["queued", "done"]);
  });

  it("colors the status of each story and loose task in an epic", async () => {
    await render({
      url: "/?side=epic:e1",
      tasks: [...defaultTasks, task({ id: "t9", title: "Loose task", epicId: "e1", status: "InReview" })],
    });
    const row = (title: string) => [...document.querySelectorAll("li")].find((li) => li.textContent?.startsWith(title))!;
    expect(dotOf(row("Login story"))).toBe("active");
    expect(dotOf(row("Loose task"))).toBe("waiting");
  });

  it("has no priority picker", async () => {
    await render({ url: "/?side=story:s1" });
    expect(byLabel("Priority")).toBeNull();
    expect(q("[data-panel-body=story]")!.textContent).not.toContain("Priority");
  });

  it("saves the done-when checklist and the description", async () => {
    await render({ url: "/?side=story:s1" });
    const add = byLabel<HTMLInputElement>("Add checklist item")!;
    await type(add, "Fast");
    await act2(() => add.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(writes()).toEqual([
      { url: "/api/stories/s1/checklist", method: "PUT", body: { checklist: [{ text: "Works offline", done: false }, { text: "Fast", done: false }] } },
    ]);
    calls.length = 0;
    const desc = byLabel<HTMLTextAreaElement>("Description")!;
    await type(desc, "As a pm\nI want to ship\nso that it works");
    await blur(desc);
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { notes: "As a pm\nI want to ship\nso that it works" } }]);
  });

  it("lists its tasks and opens the new task dialog seeded with the story", async () => {
    const { router } = await render({ url: "/?side=story:s1" });
    const panel = q("[data-panel-body=story]")!;
    expect(panel.textContent).toContain("Wire the thing");
    await click([...panel.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.startsWith("Wire the thing"))!);
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("task:t1");
  });

  it("opens the new task dialog from Add task with the story already filed", async () => {
    await render({ url: "/?side=story:s1" });
    await click([...document.querySelectorAll<HTMLElement>("[data-panel-body=story] button")].find((b) => b.textContent?.includes("Add task"))!);
    expect(q("[role=dialog]")!.textContent).toContain("New task");
    const parent = q<HTMLInputElement>("[role=dialog] [aria-label='Part of']")!;
    expect((parent.value ?? "") + parent.textContent).toContain("Login story");
  });

  it("comments go to the story thread", async () => {
    await render({ url: "/?side=story:s1" });
    expect(calls.some((c) => c.url === "/api/stories/s1/comments" && c.method === "GET")).toBe(true);
  });
});

describe("EpicPanel", () => {
  it("shows a hand-set status and clears it", async () => {
    await render({ url: "/?side=epic:e1" });
    const panel = q("[data-panel-body=epic]")!;
    expect(panel.textContent).toContain("Set by hand.");
    expect(panel.textContent).toContain("Login story");
    await pick(q("[aria-label='Status: Done']"), "From its tasks");
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { statusOverride: null } }]);
  });

  it("saves the description and opens a story from the list", async () => {
    const { router } = await render({ url: "/?side=epic:e1" });
    const desc = byLabel<HTMLTextAreaElement>("Description")!;
    expect(desc.value).toBe("Old epic");
    await type(desc, "Fresh");
    await blur(desc);
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { description: "Fresh" } }]);
    await click([...document.querySelectorAll<HTMLElement>("[data-panel-body=epic] li button")].find((b) => b.textContent?.includes("Login story"))!);
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("story:s1");
  });
});

import { act } from "react";
async function act2(fn: () => void) {
  await act(async () => fn());
  await flush();
}
void defaultOptions;

describe("epic and story dependencies", () => {
  const options = {
    ...defaultOptions,
    epics: [
      { id: "e1", title: "Accounts", termIds: [] },
      { id: "e2", title: "Billing", termIds: [] },
    ],
    stories: [
      { id: "s1", title: "Login story", epicId: "e1" },
      { id: "s2", title: "Reset password", epicId: "e1" },
      { id: "s9", title: "Invoices", epicId: "e2" },
    ],
  } as unknown as typeof defaultOptions;

  it("sets what an epic is blocked by", async () => {
    await render({ url: "/?side=epic:e1", options });
    const panel = q("[data-panel-body=epic]")!;
    expect(panel.textContent).not.toContain("Not blocked");
    await pick(byLabel("Blocked by"), "Billing");
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { dependsOn: ["e2"] } }]);
  });

  it("only offers stories from the same epic", async () => {
    await render({ url: "/?side=story:s1", options });
    await click(byLabel("Blocked by"));
    const labels = [...document.querySelectorAll<HTMLElement>("[role=option]")].map((o) => o.textContent?.trim());
    expect(labels.some((l) => l?.startsWith("Reset password"))).toBe(true);
    expect(labels.some((l) => l?.startsWith("Invoices"))).toBe(false);
    expect(labels.some((l) => l?.startsWith("Login story"))).toBe(false);
  });

  it("lists what a story is blocked by and what it blocks, and opens them", async () => {
    calls = mockFetch({
      "GET /api/stories/s1": { ...storyDetail, dependsOn: ["s2"], blocks: ["s2"] },
      "GET /api/epics/e1": { id: "e1", title: "Accounts", description: null, statusOverride: null },
    });
    const { router } = await render({ url: "/?side=story:s1", options });
    const panel = q("[data-panel-body=story]")!;
    expect(panel.textContent).toContain("Blocks");
    await click(byLabel("Open Reset password"));
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("story:s2");
  });
});
