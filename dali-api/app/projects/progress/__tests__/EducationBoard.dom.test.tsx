// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import { teamLine } from "~/education/components/taskboard/EducationBoardHeader";
import { boardData, byLabel, click, cleanup, defaultOptions, flush, mockFetch, pick, q, render, task, type, type FetchCall } from "./harness";
import { requestNewTask } from "../new-task/events";
import type { ProgressBoardData, ProgressTimelineData } from "../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;
const d = (y: number, m: number, day: number) => Date.UTC(y, m - 1, day);
const today = d(2026, 11, 3);
const iso = (ms: number) => new Date(ms).toISOString();

const offerings = [
  { id: "o1", name: "Intro to Design", type: "Miniseries", status: "Published", startsOn: "2026-10-05", endsOn: "2026-11-20", sessions: ["2026-10-05", "2026-10-19", "2026-11-04", "2026-11-18"], thisTerm: true },
  { id: "o2", name: "Figma workshop", type: "Workshop", status: "Draft", startsOn: "2026-11-10", endsOn: "2026-11-10", sessions: ["2026-11-10"], thisTerm: true },
  { id: "o3", name: "Winter fellowship", type: "Fellowship", status: "Published", startsOn: "2027-01-10", endsOn: "2027-02-20", sessions: [], thisTerm: false },
];

const options = {
  ...defaultOptions,
  members: [{ id: "u1", name: "Ada Lovelace", photoUrl: null, domainId: null }],
  domains: [],
  epics: [],
  stories: [],
  offerings,
} as unknown as TaskBoardOptions;

function data(over: Partial<ProgressBoardData> = {}): ProgressBoardData {
  const base = boardData("EducationBoard");
  return {
    ...base,
    projectId: "edu",
    projectName: "Education",
    anchor: "None",
    terms: [],
    currentTermId: null,
    currentSprintStart: null,
    todayMs: today,
    educationTerm: { code: "26F", startMs: d(2026, 9, 14), endMs: d(2026, 12, 4) },
    taskFields: {},
    ...over,
  };
}

const fields = (offeringId: string | null) => ({
  sprintStartsOn: null,
  carryCount: 0,
  carriedAt: null,
  completedAt: null,
  dueAtDefault: false,
  offeringId,
  outreach: null,
});

const cards = [
  { id: "late", title: "Late handouts", due: -2, offering: "o1" },
  { id: "week", title: "Book the room", due: 3, offering: "o1" },
  { id: "soon", title: "Order snacks", due: 9, offering: "o2" },
  { id: "far", title: "Plan the spring series", due: 40, offering: null },
];
const tasks = cards.map((c) => task({ id: c.id, title: c.title, dueAt: iso(today + c.due * DAY) }));
const taskFields = Object.fromEntries(cards.map((c) => [c.id, fields(c.offering)]));

const timeline: ProgressTimelineData = {
  epics: [],
  terms: [{ code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-12-04T00:00:00.000Z" }],
  education: {
    academicYear: 2026,
    columns: [
      { key: "term:f", kind: "Term", label: "26F", termId: "f", startsOn: "2026-09-14", endsOn: "2026-12-04" },
      { key: "interim:f:w", kind: "Interim", label: "Interim", termId: null, startsOn: "2026-12-05", endsOn: "2027-01-03" },
      { key: "term:w", kind: "Term", label: "27W", termId: "w", startsOn: "2027-01-04", endsOn: "2027-03-12" },
    ],
    offerings: offerings.map((o) => ({
      id: o.id,
      title: o.name,
      type: o.type,
      status: o.status,
      iconEmoji: null,
      startsOn: o.startsOn,
      endsOn: o.endsOn,
      sessions: o.sessions.map((date, i) => ({ id: `${o.id}-${i}`, sequence: i + 1, title: null, date })),
    })),
  },
};

let calls: FetchCall[];
beforeEach(() => {
  window.localStorage.clear();
  calls = mockFetch();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = (url = "/", extra: { canEdit?: boolean } = {}) =>
  render({ kind: "EducationBoard", url, tasks, options, data: data({ taskFields }), timeline, ...extra });

const cardTitles = () => [...document.querySelectorAll('[data-testid="progress-card"]')].map((c) => c.textContent ?? "");
const searchOf = (router: Awaited<ReturnType<typeof render>>["router"]) => router.state.location.search;

describe("Education board toolbar", () => {
  it("shows the Due filter instead of the sprint picker", async () => {
    await mount();
    expect(byLabel("Due")).not.toBeNull();
    expect(q('[role="group"][aria-label="Sprint"]')).toBeNull();
    expect(document.body.textContent).toContain("This week and overdue");
  });

  it("defaults to this week and overdue, then widens with the Due filter", async () => {
    const { router } = await mount();
    const titles = () => cardTitles().join(" | ");
    expect(titles()).toContain("Late handouts");
    expect(titles()).toContain("Book the room");
    expect(titles()).not.toContain("Order snacks");
    expect(titles()).not.toContain("Plan the spring series");

    await pick(byLabel("Due"), "Next two weeks");
    expect(searchOf(router)).toContain("due=two-weeks");
    expect(titles()).not.toContain("Late handouts");
    expect(titles()).toContain("Order snacks");

    await pick(byLabel("Due"), "All open");
    expect(searchOf(router)).toContain("due=all");
    expect(titles()).toContain("Plan the spring series");
  });

  it("marks overdue work red with no carry badge", async () => {
    await mount();
    const late = [...document.querySelectorAll('[data-testid="progress-card"]')].find((c) => c.textContent?.includes("Late handouts"))!;
    expect(late.querySelector(".text-destructive")).not.toBeNull();
    expect(late.textContent).not.toMatch(/From sprint|moved/i);
  });

  it("shows no milestone banner", async () => {
    await mount();
    expect(document.querySelector("[data-milestone]")).toBeNull();
  });
});

describe("Education board cards and filters", () => {
  it("shows the offering name in the parent slot and nothing when unlinked", async () => {
    await mount("/?due=all");
    const parentOf = (title: string) =>
      [...document.querySelectorAll('[data-testid="progress-card"]')].find((c) => c.textContent?.includes(title))!.querySelector("[data-parent]");
    expect(parentOf("Book the room")?.textContent).toBe("Intro to Design");
    expect(parentOf("Plan the spring series")).toBeNull();
  });

  it("groups the Board by offering with a No offering column", async () => {
    await mount("/?due=all&group=offering");
    const board = q('[data-view="board"]')!.textContent ?? "";
    for (const name of ["Intro to Design", "Figma workshop", "No offering"]) expect(board).toContain(name);
    expect(q('[data-parent="offering"]')).toBeNull();
  });

  it("filters to an offering from the URL and lists the offering in the Filter popover", async () => {
    await mount("/?due=all&offering=o2");
    expect(cardTitles().join(" | ")).toContain("Order snacks");
    expect(cardTitles().join(" | ")).not.toContain("Book the room");
    await click(byLabel("Filter, 1 active"));
    expect(byLabel("Offering")).not.toBeNull();
    await click(byLabel("Offering"));
    const labels = [...document.querySelectorAll("[role=option]")].map((o) => o.textContent ?? "");
    expect(labels.some((l) => l.startsWith("Any offering"))).toBe(true);
    expect(labels.some((l) => l.startsWith("Intro to Design"))).toBe(true);
    expect(labels.some((l) => l.startsWith("Winter fellowship"))).toBe(false);
  });
});

describe("Education list", () => {
  it("has an Offering column and no Sprint column", async () => {
    await mount("/?view=list&due=all");
    const headers = [...document.querySelectorAll("th")].map((h) => h.textContent?.trim());
    expect(headers).toContain("Offering");
    expect(headers).not.toContain("Sprint");
    const row = [...document.querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("Book the room"))!;
    expect(row.textContent).toContain("Intro to Design");
  });

  it("applies the Due filter and the offering filter", async () => {
    await mount("/?view=list");
    const rows = () => [...document.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "").join(" | ");
    expect(rows()).toContain("Late handouts");
    expect(rows()).not.toContain("Plan the spring series");
    cleanup();
    await mount("/?view=list&due=all&offering=o1");
    expect(rows()).toContain("Book the room");
    expect(rows()).not.toContain("Order snacks");
  });
});

describe("Education timeline", () => {
  it("draws a row per offering with held and upcoming dots and a No offering row", async () => {
    await mount("/?view=timeline");
    const rowIds = [...document.querySelectorAll("[data-row]")].map((r) => r.getAttribute("data-row"));
    expect(rowIds).toEqual(["o1", "o2", "no-offering"]);
    const intro = q('[data-row="o1"]')!;
    expect([...intro.querySelectorAll("[data-dot]")].map((x) => x.getAttribute("data-dot"))).toEqual(["held", "held", "upcoming", "upcoming"]);
    expect(q('[data-bar="o1"]')).not.toBeNull();
    expect(q('[data-bar="o2"]')).toBeNull();
    const labels = [...document.querySelectorAll("[data-label]")].map((l) => l.textContent ?? "");
    expect(labels[0]).toContain("Miniseries · 3 open tasks".replace("3", "2"));
    expect(labels[1]).toContain("Draft");
    expect(labels[2]).toContain("No offering");
  });

  it("shows the term's week columns on Term zoom and the academic year with Interim on Year zoom", async () => {
    await mount("/?view=timeline");
    expect(q("[data-column]")!.textContent).toContain("Wk 1");
    cleanup();
    await mount("/?view=timeline&zoom=year");
    expect([...document.querySelectorAll("[data-column]")].map((c) => c.getAttribute("data-column"))).toEqual([
      "term:f",
      "interim:f:w",
      "term:w",
    ]);
    expect(q('[data-row="o3"]')).not.toBeNull();
  });

  it("offers Term and Year zoom", async () => {
    await mount("/?view=timeline");
    const labels = [...document.querySelectorAll('[aria-label="Timeline zoom"] [role=radio]')].map((r) => r.textContent);
    expect(labels).toEqual(["Term", "Year"]);
  });

  it("filters the board to an offering when its row is clicked", async () => {
    const { router } = await mount("/?view=timeline");
    await click(q('[data-label="o1"]'));
    expect(searchOf(router)).toBe("?offering=o1");
  });

  it("does nothing when the No offering row is clicked", async () => {
    const { router } = await mount("/?view=timeline");
    await click(q('[data-label="no-offering"]'));
    expect(searchOf(router)).toBe("?view=timeline");
  });
});

describe("Education new task", () => {
  const openDialog = async () => {
    await act(async () => requestNewTask());
    await flush();
  };
  const dialog = () => q("[role=dialog]")!;

  it("offers an Offering chip with this term's offerings and no sprint or story", async () => {
    await mount();
    await openDialog();
    expect(q("#new-task-crumb")!.textContent).toBe("Education taskboardNew task");
    expect(byLabel("Sprint")).toBeNull();
    expect(byLabel("Parent")).toBeNull();
    await click(byLabel("Offering"));
    const labels = [...document.querySelectorAll("[role=option]")].map((o) => o.textContent ?? "");
    expect(labels[0]).toContain("No offering");
    expect(labels.some((l) => l.includes("Intro to Design"))).toBe(true);
    expect(labels.some((l) => l.includes("Figma workshop"))).toBe(true);
    expect(labels.some((l) => l.includes("Winter fellowship"))).toBe(false);
  });

  it("shows the offering icon on the chip and on every offering in the menu", async () => {
    await mount();
    await openDialog();
    expect(byLabel("Offering")!.querySelector("svg")).not.toBeNull();
    await click(byLabel("Offering"));
    const options = [...document.querySelectorAll("[role=option]")];
    expect(options[0]!.textContent).toBe("No offering");
    expect(options[0]!.querySelector("svg.lucide-graduation-cap")).toBeNull();
    for (const o of options.slice(1)) expect(o.querySelector("svg.lucide-graduation-cap")).not.toBeNull();
  });

  it("labels the deadline as before the next session once an offering is chosen", async () => {
    await mount();
    await openDialog();
    const chip = () => [...dialog().querySelectorAll("button")].find((b) => /^Due /.test(b.textContent ?? ""))!;
    expect(chip().textContent).toBe("Due Sun, Nov 8");
    await pick(byLabel("Offering"), "Intro to Design");
    expect(chip().textContent).toBe("Due Tue, Nov 3 · before next session");
  });

  it("suggests Before next session and After the last session in the deadline menu", async () => {
    await mount();
    await openDialog();
    await pick(byLabel("Offering"), "Intro to Design");
    const chip = [...dialog().querySelectorAll("button")].find((b) => /^Due /.test(b.textContent ?? ""))!;
    await click(chip);
    const menu = document.querySelector('[aria-label="Deadline suggestions"]')!.textContent ?? "";
    expect(menu).toContain("Before next session");
    expect(menu).toContain("After the last session");
  });

  it("creates the task with the offering and leaves the default deadline to the server", async () => {
    await mount();
    await openDialog();
    await pick(byLabel("Offering"), "Intro to Design");
    await type(byLabel<HTMLInputElement>("Task title")!, "Print handouts");
    await click([...dialog().querySelectorAll("button")].find((b) => b.textContent?.includes("Create task"))!);
    const create = calls.find((c) => c.method === "POST" && c.url === "/api/projects/edu/tasks")!;
    expect(create.body).toMatchObject({ title: "Print handouts", offeringId: "o1" });
    expect(create.body).not.toHaveProperty("dueAt");
  });

  it("starts with the offering the board is filtered to", async () => {
    await mount("/?due=all&offering=o2");
    await openDialog();
    expect(byLabel("Offering")!.textContent).toContain("Figma workshop");
  });
});

describe("Education board header", () => {
  it("names the term and the team", () => {
    expect(teamLine("26F", 4)).toBe("Term 26F · Team: 4 instructors and Core");
    expect(teamLine("26F", 1)).toBe("Term 26F · Team: 1 instructor and Core");
    expect(teamLine(null, 0)).toBe("Team: 0 instructors and Core");
  });
});
