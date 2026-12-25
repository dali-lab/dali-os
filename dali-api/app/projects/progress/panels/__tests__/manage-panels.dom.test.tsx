// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardSprints } from "~/lib/board-sprints.shared";
import {
  blur,
  boardData,
  byLabel,
  click,
  cleanup,
  defaultOptions,
  flush,
  mockFetch,
  pick,
  q,
  render,
  type,
  type FetchCall,
} from "../../__tests__/harness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!("ResizeObserver" in globalThis)) {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const flags = { "epic-story-management": true };

const options = {
  ...defaultOptions,
  members: [
    { id: "u1", name: "Ada Lovelace", photoUrl: null, domainId: "d1" },
    { id: "u2", name: "Grace Hopper", photoUrl: null, domainId: "d1" },
  ],
  owners: [
    { id: "u1", name: "Ada Lovelace", image: null },
    { id: "u2", name: "Grace Hopper", image: null },
    { id: "m1", name: "Mo Mentor", image: null },
  ],
  epics: [
    { id: "e1", title: "Accounts", termIds: [] },
    { id: "e2", title: "Billing", termIds: [] },
    { id: "e3", title: "Legacy", termIds: [], archived: true },
  ],
  stories: [
    { id: "s1", title: "Login story", epicId: "e1", owner: { id: "u2", name: "Grace Hopper", image: null } },
    { id: "s2", title: "Reset password", epicId: "e1", owner: null },
    { id: "s3", title: "Shelved idea", epicId: "e1", archived: true },
  ],
} as unknown as typeof defaultOptions;

const timeline = {
  epics: [],
  terms: [{ code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-12-06T00:00:00.000Z" }],
};

const storyDetail = {
  id: "s1",
  title: "Login story",
  notes: null,
  checklist: [],
  statusOverride: null,
  epicId: "e1",
  epicTitle: "Accounts",
  successMetric: null,
  owner: null,
  archivedAt: null,
};
const epicDetail = {
  id: "e1",
  title: "Accounts",
  description: "Old outcome",
  statusOverride: "Done",
  startsAt: "2026-09-28T00:00:00.000Z",
  endsAt: "2026-10-11T00:00:00.000Z",
  owner: null,
  successMetric: null,
  archivedAt: null,
};

let calls: FetchCall[];
beforeEach(() => {
  calls = mockFetch({ "GET /api/stories/s1": storyDetail, "GET /api/epics/e1": epicDetail });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const writes = () => calls.filter((c) => c.method !== "GET" && !c.url.endsWith("/view"));
const optionLabels = () => [...document.querySelectorAll<HTMLElement>("[role=option]")].map((o) => o.textContent?.trim());
const menu = (kind: string) => q(`[data-side-panel=${kind}] [aria-label='More actions']`);
const menuItems = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].map((o) => o.textContent?.trim());
const buttonNamed = (scope: Element, text: string) =>
  [...scope.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === text);

async function pickPerson(trigger: Element | null, name: string) {
  await click(trigger);
  await click([...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent?.trim().endsWith(name))!);
}

function failWrites(responses: Record<string, unknown>) {
  const log: FetchCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      log.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === "GET") {
        const data = `GET ${url}` in responses ? responses[`GET ${url}`] : { comments: [] };
        return { ok: true, status: 200, json: async () => data } as Response;
      }
      return { ok: false, status: 400, json: async () => ({ error: "Could not save." }) } as Response;
    }),
  );
  return log;
}

function thursdayTermData() {
  const term = { startMs: Date.UTC(2026, 8, 10), endMs: Date.UTC(2026, 11, 6) };
  const data = boardData();
  data.terms = [{ id: "t26f", code: "26F", ...term, runs: true, sprints: boardSprints(term, { anchor: "Monday" }) }];
  return data;
}

async function pickDay(label: string, day: string) {
  await click(byLabel(label));
  const popover = q("[data-datefield-popover]")!;
  await click(buttonNamed(popover, day)!);
}

describe("panels with the flag off", () => {
  it("keeps the epic panel as it was", async () => {
    await render({ url: "/?side=epic:e1", options, timeline });
    const panel = q("[data-panel-body=epic]")!;
    expect(byLabel("Owner")).toBeNull();
    expect(byLabel("Success metric")).toBeNull();
    expect(byLabel("Add story")).toBeNull();
    expect(byLabel("Description")).not.toBeNull();
    expect(panel.textContent).not.toContain("Activity");
    expect(calls.some((c) => c.url === "/api/epics/e1/comments")).toBe(false);
    await click(menu("epic"));
    expect(menuItems()).toEqual(["Copy link"]);
  });

  it("keeps the story panel as it was", async () => {
    await render({ url: "/?side=story:s1", options, timeline });
    expect(byLabel("Part of")).toBeNull();
    expect(byLabel("Owner")).toBeNull();
    expect(byLabel("Success metric")).toBeNull();
    expect(q("[data-panel-body=story]")!.textContent).not.toContain("You can set it by hand");
  });

  it("leaves archived stories and epics out of the lists and dependency choices", async () => {
    await render({ url: "/?side=epic:e1", options, timeline });
    expect(q("[data-panel-body=epic]")!.textContent).not.toContain("Shelved idea");
    await click(byLabel("Blocked by"));
    expect(optionLabels().some((l) => l?.startsWith("Legacy"))).toBe(false);
    expect(optionLabels().some((l) => l?.startsWith("Billing"))).toBe(true);
  });

  it("hides the new controls on boards without epic management even with the flag on", async () => {
    await render({ url: "/?side=story:s1", options, timeline, flags, kind: "CoreBoard" });
    expect(byLabel("Owner")).toBeNull();
    expect(byLabel("Part of")).toBeNull();
  });
});

describe("EpicPanel with epic management", () => {
  it("steps through the live epics and names its project above", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    expect(q("[data-side-panel=epic]")!.textContent).toContain("1 of 2");
    expect(q("[data-side-panel=epic] nav[aria-label=Breadcrumb]")!.textContent).toBe("Dalimap");
  });

  it("labels the span by the board's sprints in a Thursday-start term", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags, data: thursdayTermData() });
    const panel = q("[data-panel-body=epic]")!;
    expect(q("[aria-label^='Sprints:']")!.textContent).toBe("Sprints 4 – 5");
    expect(panel.textContent).not.toContain("Pick dates, or drag its bar on the timeline.");
    expect(byLabel("Starts")).toBeNull();
    expect(byLabel("Ends")).toBeNull();
  });

  it("sets the sprints from a named option and shows the new label", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags, data: thursdayTermData() });
    await click(q("[aria-label^='Sprints:']"));
    const rows = [...document.querySelectorAll("[aria-label='Sprint ranges'] button")].map((b) => b.textContent);
    expect(rows).toEqual([
      "This sprintSprint 9 · Nov 2 – Nov 8",
      "Next 2 sprintsSprints 9 – 10 · Nov 2 – Nov 15",
      "Rest of termSprints 9 – 13 · Nov 2 – Dec 6",
    ]);
    await click(document.querySelectorAll("[aria-label='Sprint ranges'] button")[1]!);
    expect(writes()).toEqual([
      { url: "/api/epics/e1", method: "POST", body: { startsAt: "2026-11-02T00:00:00.000Z", endsAt: "2026-11-15T00:00:00.000Z" } },
    ]);
    expect(q("[data-panel-body=epic]")!.textContent).toContain("Sprints 9 – 10");
  });

  it("offers a range up to the next lab milestone", async () => {
    const data = thursdayTermData();
    data.labMilestones = [{ id: "m1", termId: "t26f", week: 8, kind: "Demo", title: "Final demo", notes: null, startsOn: Date.UTC(2026, 10, 23), endsOn: Date.UTC(2026, 10, 27) }];
    await render({ url: "/?side=epic:e1", options, timeline, flags, data });
    await click(q("[aria-label^='Sprints:']"));
    const rows = [...document.querySelectorAll("[aria-label='Sprint ranges'] button")].map((b) => b.textContent);
    expect(rows).toContain("Until Final demoSprints 9 – 11 · Nov 2 – Nov 22");
  });

  it("picks the first and last sprint from the strip", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags, data: thursdayTermData() });
    await click(q("[aria-label^='Sprints:']"));
    expect(document.body.textContent).toContain("Click the first, then the last");
    expect(document.body.textContent).toContain("Sprints 4 – 5 · Sep 28 – Oct 11");
    await click(byLabel("Sprint 5"));
    expect(writes()).toEqual([]);
    expect(document.body.textContent).toContain("Pick the last sprint");
    await click(byLabel("Sprint 2"));
    expect(writes()).toEqual([
      { url: "/api/epics/e1", method: "POST", body: { startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-10-11T00:00:00.000Z" } },
    ]);
    expect(q("[data-panel-body=epic]")!.textContent).toContain("Sprints 2 – 5");
  });

  it("offers Set sprints for an epic without dates, and says Not scheduled to viewers", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, startsAt: null, endsAt: null } });
    await render({ url: "/?side=epic:e1", options, timeline, flags, data: thursdayTermData() });
    expect(q("[aria-label='Sprints: Not scheduled']")!.textContent).toBe("Set sprints");
    cleanup();
    await render({ url: "/?side=epic:e1", options, timeline, flags, canEdit: false });
    expect(q("[data-panel-body=epic]")!.textContent).toContain("SprintsNot scheduled");
  });

  it("offers the project team, mentors included, as owners and saves or clears the owner", async () => {
    calls = mockFetch({
      "GET /api/epics/e1": epicDetail,
      "GET /api/stories/s1": storyDetail,
    });
    const data = boardData();
    data.members = [...data.members, { id: "u9", name: "Not On Team", photoUrl: null }];
    await render({ url: "/?side=epic:e1", options, timeline, flags, data });
    await click(byLabel("Owner"));
    expect(optionLabels()).toEqual(["No owner", "ALAda Lovelace", "GHGrace Hopper", "MMMo Mentor"]);
    await click(byLabel("Owner"));
    await pickPerson(byLabel("Owner"), "Grace Hopper");
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { ownerId: "u2" } }]);
    expect(byLabel("Owner")!.textContent).toBe("GHGrace Hopper");
    calls.length = 0;
    await pick(byLabel("Owner"), "No owner");
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { ownerId: null } }]);
  });

  it("edits the outcome and the success metric", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, successMetric: "Half sign in" } });
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    expect(byLabel("Description")).toBeNull();
    const outcome = byLabel<HTMLTextAreaElement>("Outcome")!;
    expect(outcome.value).toBe("Old outcome");
    await type(outcome, "People sign in once");
    await blur(outcome);
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { description: "People sign in once" } }]);
    calls.length = 0;
    const metric = byLabel<HTMLTextAreaElement>("Success metric")!;
    expect(metric.value).toBe("Half sign in");
    await type(metric, "  Half of new members sign in  ");
    await blur(metric);
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { successMetric: "Half of new members sign in" } }]);
  });

  it("shows Outcome and Success metric only once they have text, with an Add a field row for the rest", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, description: null } });
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    expect(byLabel("Outcome")).toBeNull();
    expect(byLabel("Success metric")).toBeNull();
    const add = () => [...document.querySelectorAll<HTMLElement>("[aria-label='Add a field'] button")].map((b) => b.textContent);
    expect(add()).toEqual(["Outcome", "Success metric"]);
    await click([...document.querySelectorAll<HTMLElement>("[aria-label='Add a field'] button")].find((b) => b.textContent === "Success metric")!);
    const metric = byLabel<HTMLTextAreaElement>("Success metric")!;
    expect(metric.placeholder).toBe("How will you know it worked? Add a number to check.");
    expect(metric.value).toBe("");
    expect(add()).toEqual(["Outcome"]);
  });

  it("does not offer the hidden fields to viewers", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, description: null } });
    await render({ url: "/?side=epic:e1", options, timeline, flags, canEdit: false });
    expect(q("[aria-label='Add a field']")).toBeNull();
  });

  it("lists live stories with owner and done count, opens them, and adds one inline", async () => {
    const { router } = await render({ url: "/?side=epic:e1", options, timeline, flags });
    const panel = q("[data-panel-body=epic]")!;
    expect(panel.textContent).toContain("Stories2");
    expect(panel.textContent).not.toContain("Shelved idea");
    const row = q("[data-story-row=s1]")!;
    expect(row.textContent).not.toContain("Must");
    expect(row.textContent).toContain("1/2");
    expect(panel.textContent).toContain("Tasks without a story0");
    await click(row);
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("story:s1");
  });

  it("adds a story from the inline row", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    await click(buttonNamed(q("[data-panel-body=epic]")!, "Add story")!);
    const input = byLabel<HTMLInputElement>("New story")!;
    await type(input, "  Two factor  ");
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await flush();
    expect(writes()).toEqual([{ url: "/api/epics/e1/stories", method: "POST", body: { title: "Two factor" } }]);
    expect(input.value).toBe("");
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(byLabel("New story")).toBeNull();
    expect(buttonNamed(q("[data-panel-body=epic]")!, "Add story")).toBeDefined();
  });

  it("shows the progress bar and the epic's comments under Activity", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    const panel = q("[data-panel-body=epic]")!;
    expect(panel.textContent).toContain("1 of 2 tasks done");
    expect(panel.querySelector("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("50");
    expect(panel.textContent).toContain("Activity");
    expect(calls.some((c) => c.url === "/api/epics/e1/comments" && c.method === "GET")).toBe(true);
  });

  it("archives from the menu and restores from the banner", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    await click(menu("epic"));
    expect(menuItems()).toContain("Archive");
    await click(menu("epic"));
    await pick(menu("epic"), "Archive");
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { archived: true } }]);
    const panel = q("[data-panel-body=epic]")!;
    expect(panel.textContent).toContain("This epic is archived");
    expect(panel.textContent).toContain("Ada archived it ");
    calls.length = 0;
    await click(buttonNamed(panel, "Restore")!);
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { archived: false } }]);
    expect(panel.textContent).not.toContain("This epic is archived");
  });

  it.each(["epic", "story"] as const)("offers Undo after archiving the %s", async (kind) => {
    await render({ url: kind === "epic" ? "/?side=epic:e1" : "/?side=story:s1", options, timeline, flags });
    await pick(menu(kind), "Archive");
    await flush();
    expect(document.body.textContent).toContain(`Archived this ${kind}`);
    await click(buttonNamed(document.body, "Undo")!);
    expect(writes().at(-1)).toMatchObject({ body: { archived: false } });
    expect(q(`[data-panel-body=${kind}]`)!.textContent).not.toContain(`This ${kind} is archived`);
  });

  it("opens an archived epic from a link with its banner and its own stories", async () => {
    calls = mockFetch({ "GET /api/epics/e3": { ...epicDetail, id: "e3", archivedAt: "2026-12-01T15:00:00.000Z" } });
    const archived = {
      ...options,
      stories: [{ id: "s7", title: "Old flow", epicId: "e3", archived: true }],
    } as unknown as typeof defaultOptions;
    await render({ url: "/?side=epic:e3", options: archived, timeline, flags });
    const panel = q("[data-panel-body=epic]")!;
    expect(panel.textContent).toContain("This epic is archived");
    expect(panel.textContent).toContain("It was archived Dec 1. It's hidden from views until restored.");
    expect(panel.textContent).toContain("Old flow");
    expect(buttonNamed(panel, "Add story")).toBeUndefined();
    expect(buttonNamed(panel, "Add task")).toBeUndefined();
  });

  it("hides Add task once the epic is archived", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    const panel = q("[data-panel-body=epic]")!;
    expect(buttonNamed(panel, "Add task")).toBeDefined();
    await pick(menu("epic"), "Archive");
    expect(buttonNamed(panel, "Add task")).toBeUndefined();
  });

  it("puts the epic back as it was when archiving fails", async () => {
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    failWrites({ "GET /api/epics/e1": epicDetail });
    await pick(menu("epic"), "Archive");
    await flush();
    const panel = q("[data-panel-body=epic]")!;
    expect(panel.textContent).not.toContain("This epic is archived");
    expect(buttonNamed(panel, "Add task")).toBeDefined();
  });

  it("puts the previous owner back when the owner change fails", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, owner: { id: "u1", name: "Ada Lovelace", image: null } } });
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    const log = failWrites({});
    await pickPerson(byLabel("Owner"), "Grace Hopper");
    await flush();
    expect(log.filter((c) => c.method === "POST")).toEqual([{ url: "/api/epics/e1", method: "POST", body: { ownerId: "u2" } }]);
    expect(byLabel("Owner")!.textContent).toBe("ALAda Lovelace");
  });

  it("names who archived the epic by first name", async () => {
    calls = mockFetch({
      "GET /api/epics/e1": {
        ...epicDetail,
        archivedAt: "2026-11-30T15:00:00.000Z",
        archivedBy: { id: "u9", name: "Grace Hopper" },
      },
    });
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    expect(q("[data-panel-body=epic] [role=status]")!.textContent).toContain(
      "Grace archived it Nov 30. It's hidden from views until restored.",
    );
  });

  it("shows the banner without Restore or menu for viewers", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, archivedAt: "2026-12-01T15:00:00.000Z" } });
    await render({ url: "/?side=epic:e1", options, timeline, flags, canEdit: false });
    const panel = q("[data-panel-body=epic]")!;
    expect(panel.textContent).toContain("This epic is archived");
    expect(buttonNamed(panel, "Restore")).toBeUndefined();
    await click(menu("epic"));
    expect(menuItems()).toEqual(["Copy link"]);
    expect(byLabel("Owner")).toBeNull();
    expect(q("[aria-label^='Sprints:']")).toBeNull();
    expect(panel.textContent).toContain("Sep 28 – Oct 11");
  });
});

describe("StoryPanel with epic management", () => {
  it("steps through the live stories of its epic", async () => {
    const { router } = await render({ url: "/?side=story:s1", options, timeline, flags });
    expect(q("[data-side-panel=story]")!.textContent).toContain("1 of 2");
    await click(byLabel("Next"));
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("story:s2");
  });

  it("moves the story to another live epic", async () => {
    await render({ url: "/?side=story:s1", options, timeline, flags });
    await click(byLabel("Part of"));
    expect(optionLabels()).toEqual(["Accounts", "Billing"]);
    await type(q<HTMLInputElement>("input[aria-label='Search epics']")!, "bil");
    await flush();
    expect(optionLabels()).toEqual(["Billing"]);
    await click(byLabel("Part of"));
    await pick(byLabel("Part of"), "Billing");
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { epicId: "e2" } }]);
  });

  it("sets the owner from the team and says the status can be set by hand", async () => {
    await render({ url: "/?side=story:s1", options, timeline, flags });
    expect(q("[data-panel-body=story]")!.textContent).toContain("Set from its tasks. You can set it by hand.");
    await pickPerson(byLabel("Owner"), "Ada Lovelace");
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { ownerId: "u1" } }]);
  });

  it("hides Done when and Success metric until they are set, then saves the metric", async () => {
    calls = mockFetch({ "GET /api/stories/s1": storyDetail });
    await render({ url: "/?side=story:s1", options, timeline, flags });
    expect(byLabel("Success metric")).toBeNull();
    expect(byLabel("Add checklist item")).toBeNull();
    const add = () => [...document.querySelectorAll<HTMLElement>("[aria-label='Add a field'] button")];
    expect(add().map((b) => b.textContent)).toEqual(["Done when", "Success metric"]);
    await click(add().find((b) => b.textContent === "Success metric")!);
    const metric = byLabel<HTMLTextAreaElement>("Success metric")!;
    expect(metric.value).toBe("");
    expect(add().map((b) => b.textContent)).toEqual(["Done when"]);
    await type(metric, "Sign in under 5 seconds");
    await blur(metric);
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { successMetric: "Sign in under 5 seconds" } }]);
  });

  it("archives and restores", async () => {
    await render({ url: "/?side=story:s1", options, timeline, flags });
    await pick(menu("story"), "Archive");
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { archived: true } }]);
    const panel = q("[data-panel-body=story]")!;
    expect(panel.textContent).toContain("This story is archived");
    expect(panel.textContent).toContain("Ada archived it ");
    calls.length = 0;
    await pick(menu("story"), "Restore");
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { archived: false } }]);
    expect(panel.textContent).not.toContain("This story is archived");
  });
  it("puts the story back as it was when archiving or an owner change fails", async () => {
    calls = mockFetch({ "GET /api/stories/s1": { ...storyDetail, owner: { id: "u2", name: "Grace Hopper", image: null } } });
    await render({ url: "/?side=story:s1", options, timeline, flags });
    failWrites({});
    await pick(menu("story"), "Archive");
    await flush();
    const panel = q("[data-panel-body=story]")!;
    expect(panel.textContent).not.toContain("This story is archived");
    await pickPerson(byLabel("Owner"), "Ada Lovelace");
    await flush();
    expect(byLabel("Owner")!.textContent).toBe("GHGrace Hopper");
  });

  it("hides Add task on an archived story and on a story in an archived epic", async () => {
    calls = mockFetch({ "GET /api/stories/s1": { ...storyDetail, archivedAt: "2026-12-01T15:00:00.000Z" } });
    await render({ url: "/?side=story:s1", options, timeline, flags });
    expect(buttonNamed(q("[data-panel-body=story]")!, "Add task")).toBeUndefined();
    cleanup();
    calls = mockFetch({ "GET /api/stories/s7": { ...storyDetail, id: "s7", epicId: "e3", epicTitle: "Legacy" } });
    const inArchived = {
      ...options,
      stories: [...options.stories, { id: "s7", title: "Old flow", epicId: "e3" }],
    } as unknown as typeof defaultOptions;
    await render({ url: "/?side=story:s7", options: inArchived, timeline, flags });
    expect(buttonNamed(q("[data-panel-body=story]")!, "Add task")).toBeUndefined();
    cleanup();
    calls = mockFetch({ "GET /api/stories/s1": storyDetail });
    await render({ url: "/?side=story:s1", options, timeline, flags });
    expect(buttonNamed(q("[data-panel-body=story]")!, "Add task")).toBeDefined();
  });

  it("names who archived the story, or says when it was archived when nobody is recorded", async () => {
    calls = mockFetch({
      "GET /api/stories/s1": { ...storyDetail, archivedAt: "2026-11-30T15:00:00.000Z", archivedBy: { id: "u9", name: "Grace Hopper" } },
    });
    await render({ url: "/?side=story:s1", options, timeline, flags });
    expect(q("[data-panel-body=story] [role=status]")!.textContent).toContain("Grace archived it Nov 30.");
  });

  it("falls back to the date when the archiver is unknown", async () => {
    calls = mockFetch({ "GET /api/stories/s1": { ...storyDetail, archivedAt: "2026-11-30T15:00:00.000Z", archivedBy: null } });
    await render({ url: "/?side=story:s1", options, timeline, flags });
    expect(q("[data-panel-body=story] [role=status]")!.textContent).toContain(
      "It was archived Nov 30. It's hidden from views until restored.",
    );
  });
});

describe("Blocked by with epic management", () => {
  const blockers = () => [...document.querySelectorAll("[data-blocker]")].map((b) => b.textContent);
  const row = (label: string) =>
    [...document.querySelectorAll("[data-panel-body] span")].find((s) => s.textContent === label)!.parentElement!;

  it("names what an epic waits on, and says None when nothing waits on it", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, dependsOn: ["e2"], blocks: [] } });
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    expect(blockers()).toEqual(["Billing"]);
    expect(q("[data-panel-body=epic]")!.textContent).not.toContain("Depends on");
    expect(row("Blocks").textContent).toBe("BlocksNone");
  });

  it("adds a blocking epic, leaving archived epics and itself out", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, dependsOn: [], blocks: [] } });
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    expect(byLabel("Blocked by")!.textContent).toBe("Add blocker");
    await click(byLabel("Blocked by"));
    expect(optionLabels()).toEqual(["Billing"]);
    await click(document.querySelector("[role=option]"));
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { dependsOn: ["e2"] } }]);
    expect(blockers()).toEqual(["Billing"]);
  });

  it("takes a blocker off by picking it again", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, dependsOn: ["e2"], blocks: [] } });
    await render({ url: "/?side=epic:e1", options, timeline, flags });
    await pick(byLabel("Blocked by"), "Billing");
    expect(writes()).toEqual([{ url: "/api/epics/e1", method: "POST", body: { dependsOn: [] } }]);
    expect(blockers()).toEqual([]);
  });

  it("opens a blocker from the button beside it", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, dependsOn: ["e2"], blocks: [] } });
    const { router } = await render({ url: "/?side=epic:e1", options, timeline, flags });
    await click(byLabel("Open Billing"));
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("epic:e2");
  });

  it("opens an epic that waits on this one from Blocks", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, dependsOn: [], blocks: ["e2"] } });
    const { router } = await render({ url: "/?side=epic:e1", options, timeline, flags });
    expect(row("Blocks").textContent).toBe("BlocksBilling");
    await click(row("Blocks").querySelector("button"));
    expect(new URLSearchParams(router.state.location.search).get("side")).toBe("epic:e2");
  });

  it("shows viewers the blockers with nothing to change", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, dependsOn: ["e2"], blocks: [] } });
    await render({ url: "/?side=epic:e1", options, timeline, flags, canEdit: false });
    expect(blockers()).toEqual(["Billing"]);
    expect(byLabel("Blocked by")).toBeNull();
    expect(byLabel("Open Billing")).not.toBeNull();
  });

  it("says None to viewers when nothing blocks an epic", async () => {
    calls = mockFetch({ "GET /api/epics/e1": { ...epicDetail, dependsOn: [], blocks: [] } });
    await render({ url: "/?side=epic:e1", options, timeline, flags, canEdit: false });
    expect(row("Blocked by").textContent).toBe("Blocked byNone");
  });

  it("offers a story only the live stories in its epic", async () => {
    calls = mockFetch({ "GET /api/stories/s1": { ...storyDetail, dependsOn: [], blocks: ["s2"] } });
    await render({ url: "/?side=story:s1", options, timeline, flags });
    expect(row("Blocks").textContent).toBe("BlocksReset password");
    await click(byLabel("Blocked by"));
    expect(optionLabels()).toEqual(["Reset password"]);
    await click(document.querySelector("[role=option]"));
    expect(writes()).toEqual([{ url: "/api/stories/s1", method: "POST", body: { dependsOn: ["s2"] } }]);
    expect(blockers()).toEqual(["Reset password"]);
  });

  it("sets a story's own sprints, which its tasks stand in for until then", async () => {
    calls = mockFetch({ "GET /api/stories/s1": { ...storyDetail, startsAt: null, endsAt: null } });
    await render({ url: "/?side=story:s1", options, timeline, flags, data: thursdayTermData() });
    await click(q("[aria-label^='Sprints:']"));
    await click(document.querySelectorAll("[aria-label='Sprint ranges'] button")[0]!);
    expect(writes()).toEqual([
      { url: "/api/stories/s1", method: "POST", body: { startsAt: "2026-11-02T00:00:00.000Z", endsAt: "2026-11-08T00:00:00.000Z" } },
    ]);
    expect(q("[aria-label^='Sprints:']")!.textContent).toBe("Sprint 9");
  });

  it("keeps Blocked by when the flag is off", async () => {
    calls = mockFetch({ "GET /api/stories/s1": { ...storyDetail, dependsOn: ["s2"], blocks: [] } });
    await render({ url: "/?side=story:s1", options, timeline });
    expect(byLabel("Blocked by")).not.toBeNull();
    expect(blockers()).toEqual(["Reset password"]);
  });
});
