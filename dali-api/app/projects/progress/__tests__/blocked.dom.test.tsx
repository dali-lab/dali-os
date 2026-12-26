// @vitest-environment jsdom
import { pickFilter } from "~/components/__tests__/filter-bar-helpers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProgressTimelineData } from "../types";
import type { TaskBoardOptions, TaskCardModel } from "~/projects/lib/task-board";
import { boardData, cleanup, click, defaultOptions, mockFetch, render, sprints, task } from "./harness";
import { dotOf } from "./status-dots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ON = { "epic-story-management": true };
const sprint = sprints[1]!.startsOn;
const fields = { sprintStartsOn: sprint, carryCount: 0, carriedAt: null, completedAt: null, dueAtDefault: true, offeringId: null, outreach: null };

const tasks: TaskCardModel[] = [
  task({ id: "a", title: "Map tile caching", status: "InProgress" }),
  task({ id: "b", title: "Trail reports", status: "Todo" }),
  task({ id: "c", title: "Map layers", status: "Todo", dependsOn: ["a"] }),
  task({ id: "d", title: "Ranger admin", status: "Todo", dependsOn: ["a", "b"] }),
  task({ id: "e", title: "Offline mode", status: "Todo", dependsOn: ["done1"] }),
  task({ id: "done1", title: "Setup", status: "Done" }),
];

function data() {
  const base = boardData();
  return {
    ...base,
    rollups: {
      epics: { e1: { computed: "InProgress", override: null, effective: "InProgress" }, e2: { computed: "Todo", override: null, effective: "Todo" } },
      stories: { s1: { computed: "InProgress", override: null, effective: "InProgress" }, s2: { computed: "Todo", override: null, effective: "Todo" } },
    },
    taskFields: Object.fromEntries(tasks.map((t) => [t.id, fields])),
  } as typeof base;
}

const options: TaskBoardOptions = {
  ...defaultOptions,
  epics: [
    { id: "e1", title: "Accounts", termIds: [] },
    { id: "e2", title: "Search", termIds: [] },
  ],
  stories: [
    { id: "s1", title: "Login story", epicId: "e1" },
    { id: "s2", title: "Logout story", epicId: "e1" },
  ],
};

const timeline: ProgressTimelineData = {
  epics: [
    {
      id: "e1",
      title: "Accounts",
      startsAt: null,
      endsAt: null,
      stories: [
        { id: "s1", title: "Login story", startsAt: null, endsAt: null, tasks: [] },
        { id: "s2", title: "Logout story", startsAt: null, endsAt: null, tasks: [], dependsOn: ["s1"] },
      ],
      tasks: [],
    },
    { id: "e2", title: "Search", startsAt: null, endsAt: null, dependsOn: ["e1"], stories: [], tasks: [] },
  ],
  terms: [],
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

async function mount(url: string, over: { tasks?: TaskCardModel[] } = {}) {
  mockFetch();
  return render({ url, flags: ON, data: data(), tasks: over.tasks ?? tasks, options, timeline });
}

const marks = () => [...document.querySelectorAll<HTMLElement>("[data-blocked-mark]")];
const cardOf = (title: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="progress-card"]')].find((c) => c.textContent?.startsWith(title));
const rowOf = (title: string) => [...document.querySelectorAll<HTMLElement>("tbody tr")].find((r) => r.querySelector("td")?.textContent?.startsWith(title) || r.querySelector("td button")?.textContent === title);

async function hoverList(mark: HTMLElement) {
  const { act } = await import("react");
  await act(async () => {
    mark.focus();
    await new Promise((r) => setTimeout(r, 0));
  });
  return document.querySelector("[role=tooltip]")?.textContent ?? "";
}

describe("Blocked mark on the Board", () => {
  it("names the one blocker on a blocked card", async () => {
    await mount("/");
    const mark = cardOf("Map layers")!.querySelector("[data-blocked-mark]")!;
    expect(mark.textContent).toBe("Blocked by Map tile caching");
  });

  it("adds +N for more than one open blocker", async () => {
    await mount("/");
    expect(cardOf("Ranger admin")!.querySelector("[data-blocked-mark]")!.textContent).toBe("Blocked by Map tile caching +1");
  });

  it("lists every blocker with its status on hover", async () => {
    await mount("/");
    const text = await hoverList(cardOf("Ranger admin")!.querySelector<HTMLElement>("[data-blocked-mark]")!);
    expect(text).toContain("Map tile caching");
    expect(text).toContain("In progress");
    expect(text).toContain("Trail reports");
    expect(text).toContain("To do");
  });

  it("colors each blocker's status in the tooltip", async () => {
    await mount("/");
    await hoverList(cardOf("Ranger admin")!.querySelector<HTMLElement>("[data-blocked-mark]")!);
    expect([...document.querySelectorAll("[role=tooltip] li")].map(dotOf)).toEqual(["active", "queued"]);
  });

  it("shows no mark on an unblocked card or when the blocker is done", async () => {
    await mount("/");
    expect(cardOf("Map tile caching")!.querySelector("[data-blocked-mark]")).toBeNull();
    expect(cardOf("Offline mode")!.querySelector("[data-blocked-mark]")).toBeNull();
  });
});

describe("Blocked mark and column on the List", () => {
  it("says only Blocked below wide screens, so the task name keeps its room", async () => {
    await mount("/?view=list&sprint=all");
    const mark = rowOf("Map layers")!.querySelector<HTMLElement>("[data-blocked-mark]")!;
    const rest = [...mark.querySelectorAll("span")].find((n) => n.textContent === " by Map tile caching")!;
    expect(rest.className).toBe("hidden 2xl:inline");
    expect(mark.getAttribute("aria-label")).toBe("Blocked by Map tile caching");
    expect(await hoverList(mark)).toContain("Map tile caching");
  });

  it("marks a blocked row", async () => {
    await mount("/?view=list&sprint=all");
    expect(rowOf("Map layers")!.querySelector("[data-blocked-mark]")!.textContent).toBe("Blocked by Map tile caching");
    expect(rowOf("Offline mode")!.querySelector("[data-blocked-mark]")).toBeNull();
  });

  it("hides the Blocked by column until Display turns it on", async () => {
    await mount("/?view=list&sprint=all");
    expect([...document.querySelectorAll("th")].some((th) => th.textContent === "Blocked by")).toBe(false);
    await click([...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.includes("Display")) ?? null);
    const toggle = [...document.querySelectorAll<HTMLElement>("label")].find((l) => l.textContent?.trim() === "Blocked by")!;
    await click(toggle.querySelector("input"));
    expect([...document.querySelectorAll("th")].some((th) => th.textContent === "Blocked by")).toBe(true);
    expect(rowOf("Ranger admin")!.textContent).toContain("Map tile caching, Trail reports");
  });
});

describe("Blocked mark on the Outline", () => {
  it("marks blocked epics and stories", async () => {
    await mount("/?view=outline");
    expect(rowOf("Search")!.querySelector("[data-blocked-mark]")!.textContent).toBe("Blocked by Accounts");
    expect(rowOf("Logout story")!.querySelector("[data-blocked-mark]")!.textContent).toBe("Blocked by Login story");
    expect(rowOf("Login story")!.querySelector("[data-blocked-mark]")).toBeNull();
  });
});

describe("Dependencies filter", () => {
  const filterTo = (option: string) => pickFilter("Dependencies", option);

  it("narrows the Board to blocked tasks and back", async () => {
    await mount("/");
    await filterTo("Blocked");
    const titles = [...document.querySelectorAll('[data-testid="progress-card"]')].map((c) => c.textContent);
    expect(titles.some((t) => t?.includes("Map layers"))).toBe(true);
    expect(titles.some((t) => t?.includes("Ranger admin"))).toBe(true);
    expect(titles.some((t) => t?.includes("Trail reports"))).toBe(false);
    expect(titles.some((t) => t?.includes("Offline mode"))).toBe(false);
  });

  it("narrows the List to blocking tasks", async () => {
    await mount("/?view=list&sprint=all");
    await filterTo("Blocking");
    expect(rowOf("Map tile caching")).toBeTruthy();
    expect(rowOf("Trail reports")).toBeTruthy();
    expect(rowOf("Map layers")).toBeFalsy();
  });

  it("narrows the Outline to epics and stories that are blocked", async () => {
    await mount("/?view=outline");
    await filterTo("Blocked");
    expect(rowOf("Search")).toBeTruthy();
    expect(rowOf("Logout story")).toBeTruthy();
    expect(rowOf("Login story")).toBeFalsy();
  });
});
