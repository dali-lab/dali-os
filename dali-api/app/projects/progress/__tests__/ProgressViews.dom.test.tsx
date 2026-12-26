// @vitest-environment jsdom
import { filterColumns } from "~/components/__tests__/filter-bar-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardKind, ProgressTimelineData } from "../types";
import { boardData, byLabel, cleanup, click, defaultOptions, mockFetch, q, render } from "./harness";
import { DISPLAY_STORAGE_PREFIX } from "../state";
import { clearCreateRequest } from "../timeline/planning";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ON = { "epic-story-management": true };

const TIMELINE: ProgressTimelineData = {
  epics: [
    { id: "e1", title: "Accounts", startsAt: "2026-10-26T00:00:00.000Z", endsAt: "2026-11-08T00:00:00.000Z", stories: [], tasks: [] },
    { id: "e2", title: "Someday", startsAt: null, endsAt: null, stories: [], tasks: [] },
  ],
  terms: [
    { code: "26S", startsAt: "2026-03-30T00:00:00.000Z", endsAt: "2026-06-10T00:00:00.000Z" },
    { code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-11-24T00:00:00.000Z" },
  ],
};

const OPTIONS = {
  ...defaultOptions,
  epics: [
    { id: "e1", title: "Accounts", termIds: [] },
    { id: "e2", title: "Someday", termIds: [] },
  ],
  stories: [],
} as typeof defaultOptions;

async function mount(url = "/", opts: { flags?: Record<string, boolean>; kind?: BoardKind } = {}) {
  mockFetch();
  return render({
    url,
    flags: opts.flags ?? ON,
    kind: opts.kind,
    data: boardData(opts.kind),
    timeline: TIMELINE,
    options: OPTIONS,
  });
}

const radios = (label: string) => [...document.querySelectorAll(`[role=radiogroup][aria-label="${label}"] [role=radio]`)].map((r) => r.textContent);
const radio = (label: string, text: string) =>
  [...document.querySelectorAll<HTMLElement>(`[role=radiogroup][aria-label="${label}"] [role=radio]`)].find((r) => r.textContent === text)!;
const button = (text: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim().startsWith(text)) ?? null;
const items = () => [...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent);
const stored = () => JSON.parse(window.localStorage.getItem(`${DISPLAY_STORAGE_PREFIX}p1`) ?? "{}");

beforeEach(() => window.localStorage.clear());

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  clearCreateRequest();
  vi.unstubAllGlobals();
});

describe("Tasks and Plan switches", () => {
  it("shows Tasks | Plan and the layouts of the open side", async () => {
    await mount();
    expect(radios("Progress area")).toEqual(["Tasks", "Plan"]);
    expect(radios("Layout")).toEqual(["Board", "List"]);
    expect(radios("Progress view")).toEqual([]);
  });

  it("updates the URL and returns to the remembered layout of each side", async () => {
    const { router } = await mount();
    await click(radio("Progress area", "Plan"));
    expect(router.state.location.search).toBe("?view=timeline");
    expect(radios("Layout")).toEqual(["Timeline", "Outline"]);
    await click(radio("Layout", "Outline"));
    expect(router.state.location.search).toBe("?view=outline");
    await click(radio("Progress area", "Tasks"));
    expect(router.state.location.search).toBe("");
    await click(radio("Layout", "List"));
    expect(router.state.location.search).toBe("?view=list");
    await click(radio("Progress area", "Plan"));
    expect(router.state.location.search).toBe("?view=outline");
    await click(radio("Progress area", "Tasks"));
    expect(router.state.location.search).toBe("?view=list");
    expect(stored().layouts).toEqual({ tasks: "list", plan: "outline" });
  });

  it("opens Plan in Outline for a person whose stored list mode was Plan", async () => {
    window.localStorage.setItem(`${DISPLAY_STORAGE_PREFIX}p1`, JSON.stringify({ listMode: "plan" }));
    const { router } = await mount();
    await click(radio("Progress area", "Plan"));
    expect(router.state.location.search).toBe("?view=outline");
  });

  it("keeps old links working", async () => {
    await mount("/?view=timeline");
    expect(q("[data-view=timeline]")).not.toBeNull();
    expect(radio("Progress area", "Plan").getAttribute("aria-checked")).toBe("true");
    cleanup();
    await mount("/?view=list");
    expect(q("[data-view=list]")).not.toBeNull();
    expect(radio("Progress area", "Tasks").getAttribute("aria-checked")).toBe("true");
  });

  it("hides the side switch on the Core board and shows only Board and List", async () => {
    await mount("/?view=timeline", { kind: "CoreBoard" });
    expect(byLabel("Progress area")).toBeNull();
    expect(radios("Layout")).toEqual(["Board", "List"]);
  });

  it("gives the Education Plan no layout switch", async () => {
    const { router } = await mount("/", { kind: "EducationBoard" });
    expect(radios("Progress area")).toEqual(["Tasks", "Plan"]);
    await click(radio("Progress area", "Plan"));
    expect(router.state.location.search).toBe("?view=timeline");
    expect(byLabel("Layout")).toBeNull();
  });

  it("keeps today's single Board, List, Timeline switch with the flag off", async () => {
    await mount("/", { flags: {} });
    expect(radios("Progress view")).toEqual(["Board", "List", "Timeline"]);
    expect(byLabel("Progress area")).toBeNull();
    expect(byLabel("Layout")).toBeNull();
    expect(button("Filter")).not.toBeNull();
    expect(button("Display")).not.toBeNull();
    expect(button("New task")).not.toBeNull();
    expect(byLabel("Sprint")).not.toBeNull();
  });
});

describe("toolbar order", () => {
  it("groups the layouts with Filter and Display, apart from Tasks | Plan", async () => {
    await mount();
    const group = button("Display")!.closest(".ml-auto")!;
    expect(group.contains(byLabel("Layout"))).toBe(true);
    expect(group.contains(byLabel("Progress area"))).toBe(false);
  });

  it.each(["/", "/?view=list", "/?view=timeline", "/?view=outline"])("is the same on %s", async (url) => {
    await mount(url);
    const toolbar = q("[role=toolbar]")!;
    const period = toolbar.querySelector("[aria-label=Sprint], [data-timeline-controls]")!;
    const order = [byLabel("Progress area"), period, button("Filter"), button("Display"), byLabel("Layout"), button("New task")];
    for (const el of order) expect(el).not.toBeNull();
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it("opens Filter and Display on the Timeline", async () => {
    await mount("/?view=timeline");
    expect(await filterColumns()).toContain("Owner");
    await click(button("Display"));
    expect(document.body.textContent).toContain("Show stories expanded");
    expect(document.body.textContent).toContain("Show milestones");
  });

  it("gives Outline Display columns and Show archived and no List mode segment", async () => {
    await mount("/?view=outline");
    await click(button("Display"));
    expect(document.body.textContent).toContain("Columns");
    expect(document.body.textContent).toContain("Tasks done");
    expect(document.body.textContent).not.toContain("Priority");
    expect(document.body.textContent).toContain("Show archived");
    expect(byLabel("List mode")).toBeNull();
  });

  it("hides the Outline columns a person turns off", async () => {
    await mount("/?view=outline");
    expect([...document.querySelectorAll("thead th")].map((th) => th.textContent)).toContain("Owner");
    cleanup();
    window.localStorage.setItem(`${DISPLAY_STORAGE_PREFIX}p1`, JSON.stringify({ planColumns: { owner: false } }));
    await mount("/?view=outline");
    expect([...document.querySelectorAll("thead th")].map((th) => th.textContent)).not.toContain("Owner");
  });
});

describe("term stepper", () => {
  it("drops the Term and All terms segment and the epic scope segment", async () => {
    await mount("/?view=timeline");
    expect(byLabel("Timeline zoom")).toBeNull();
    expect(byLabel("Epics shown")).toBeNull();
    expect(q("[data-timeline-controls]")!.textContent).toContain("26F");
  });

  it("offers All terms in the stepper menu and writes it to the URL", async () => {
    const { router } = await mount("/?view=timeline");
    await click(button("26F"));
    expect(items()).toEqual(["All terms", "26S", "26F"]);
    await click([...document.querySelectorAll<HTMLElement>("[role=menuitem]")][0]!);
    expect(router.state.location.search).toContain("zoom=all");
    expect(q("[data-timeline-controls]")!.textContent).toContain("All terms");
    expect(byLabel("Previous term")!.hasAttribute("disabled")).toBe(true);
  });

  it("steps terms on Outline too", async () => {
    const { router } = await mount("/?view=outline");
    await click(byLabel("Previous term"));
    expect(router.state.location.search).toContain("term=26S");
  });
});

describe("Not scheduled", () => {
  it("lists epics with no weeks at the bottom of the Timeline", async () => {
    await mount("/?view=timeline");
    expect(q('[data-group="unscheduled"]')!.textContent).toBe("Not scheduled");
    expect(q('[data-label="e2"]')).not.toBeNull();
  });

  it("keeps an unscheduled epic in the Outline for every term", async () => {
    await mount("/?view=outline&term=26S");
    expect(q('tr[data-epic-id="e2"]')).not.toBeNull();
    expect(q('tr[data-epic-id="e1"]')).toBeNull();
  });
});

describe("New task menu", () => {
  it("lists Task, Story, Epic on Tasks", async () => {
    await mount();
    await click(byLabel("More to create"));
    expect(items()).toEqual(["TaskC", "Story⇧S", "Epic⇧E"]);
  });

  it("lists Epic, Story, Task on Plan", async () => {
    await mount("/?view=outline");
    await click(byLabel("More to create"));
    expect(items()).toEqual(["Epic⇧E", "Story⇧S", "TaskC"]);
  });

  it("is a plain New task button on Core", async () => {
    await mount("/", { kind: "CoreBoard" });
    expect(q("[data-new-split]")).toBeNull();
    expect(button("New task")).not.toBeNull();
  });

  it("opens Plan in its last layout from Tasks and asks for the inline row", async () => {
    window.localStorage.setItem(`${DISPLAY_STORAGE_PREFIX}p1`, JSON.stringify({ layouts: { tasks: "board", plan: "outline" } }));
    const { router } = await mount();
    await click(byLabel("More to create"));
    await click([...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((m) => m.textContent?.startsWith("Epic"))!);
    await new Promise((r) => setTimeout(r, 0));
    expect(router.state.location.search).toBe("?view=outline");
    expect(q('[data-view="outline"] input[aria-label="Epic name"]')).not.toBeNull();
  });

  it("adds inline in the Timeline from Plan", async () => {
    const { router } = await mount("/?view=timeline");
    await click(byLabel("More to create"));
    await click([...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((m) => m.textContent?.startsWith("Epic"))!);
    await new Promise((r) => setTimeout(r, 0));
    expect(router.state.location.search).toBe("?view=timeline");
    expect(byLabel("New epic")).not.toBeNull();
  });
});

describe("List carry label", () => {
  it("reads From sprint N like the Board", async () => {
    const data = boardData();
    data.taskFields.t1 = { ...data.taskFields.t1!, carryCount: 1 };
    mockFetch();
    await render({ url: "/?view=list", flags: ON, data, timeline: TIMELINE, options: OPTIONS });
    expect(q("[data-view=list]")!.textContent).toContain("From sprint 5");
    expect(q("[data-view=list]")!.textContent).not.toContain("Moved 1");
  });
});
