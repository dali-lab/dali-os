import { describe, expect, it } from "vitest";
import { DAY_MS } from "~/lib/lab-weeks.shared";
import { columnIndexAt, dragEdge, isCompact, placeBar, placeDay } from "../layout";
import { applyWeekToBoardParams, applyZoomToParams, parseZoom, stepTerm } from "../params";
import {
  buildEpicRows,
  carryLabel,
  columnsForAllTerms,
  columnsForTerm,
  epicsInTerm,
  countTasks,
  milestonesForColumns,
  pickTerm,
  weekHover,
} from "../sources";
import { summarizeThisWeek } from "../this-week";
import { epicHintFor, sprintRangeLabel } from "../hover";
import type { TimelineEpic } from "~/projects/lib/timeline-types";

const d = (s: string) => Date.parse(`${s}T00:00:00Z`);
const TERM = { code: "26S", startsAt: "2026-03-30T00:00:00.000Z", endsAt: "2026-06-10T00:00:00.000Z" };
const TERM_W = { code: "26W", startsAt: "2026-01-05T00:00:00.000Z", endsAt: "2026-03-20T00:00:00.000Z" };
const TERM_F = { code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-11-25T00:00:00.000Z" };

describe("columns", () => {
  it("lays the term out as lab weeks that all fit one row", () => {
    const cols = columnsForTerm(TERM, d("2026-04-22"));
    expect(cols[0]!.label).toBe("Wk 1");
    expect(cols.map((c) => c.week)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(cols.find((c) => c.current)!.week).toBe(4);
    expect(cols.filter((c) => c.current)).toHaveLength(1);
  });

  it("starts at Wk 0 when the term opens before the first Monday", () => {
    const cols = columnsForTerm({ ...TERM, startsAt: "2026-03-26T00:00:00.000Z" }, d("2026-03-27"));
    expect(cols[0]!.week).toBe(0);
    expect(cols[0]!.compactLabel).toBe("0");
  });

  it("collapses gaps in All terms to one column per term the project ran", () => {
    const cols = columnsForAllTerms([TERM_F, TERM_W, TERM], d("2026-04-22"), { "26S": 4 });
    expect(cols.map((c) => c.termCode)).toEqual(["26W", "26S", "26F"]);
    expect(cols[1]!.caption).toBe("Team of 4 · Mar 30 to Jun 10");
    expect(cols[1]!.current).toBe(true);
    expect(cols[0]!.muted).toBe(true);
    expect(cols[2]!.muted).toBe(false);
  });

  it("opens on the live term, else the next, and honors a request", () => {
    expect(pickTerm([TERM_W, TERM, TERM_F], d("2026-04-22"), null)!.code).toBe("26S");
    expect(pickTerm([TERM_W, TERM, TERM_F], d("2026-07-01"), null)!.code).toBe("26F");
    expect(pickTerm([TERM_W, TERM, TERM_F], d("2026-04-22"), "26W")!.code).toBe("26W");
    expect(pickTerm([], 0, null)).toBeNull();
  });

  it("compacts when a panel is open or the container is narrow", () => {
    expect(isCompact(1200, true)).toBe(true);
    expect(isCompact(600, false)).toBe(true);
    expect(isCompact(1200, false)).toBe(false);
    expect(isCompact(0, false)).toBe(false);
  });
});

describe("bar placement", () => {
  const cols = columnsForTerm(TERM, d("2026-04-22"));

  it("places a bar over whole weeks", () => {
    const p = placeBar(cols, d("2026-04-06"), d("2026-04-19"))!;
    expect(p.left).toBeCloseTo(1 / 10);
    expect(p.width).toBeCloseTo(2 / 10);
    expect(p.clippedStart || p.clippedEnd).toBe(false);
  });

  it("places mid-week dates inside the week column", () => {
    const p = placeBar(cols, d("2026-03-30") + 3.5 * DAY_MS, d("2026-04-05"))!;
    expect(p.left).toBeGreaterThan(0);
    expect(p.left).toBeLessThan(0.1);
  });

  it("clips a bar that runs past either edge", () => {
    const p = placeBar(cols, d("2026-03-01"), d("2026-07-30"))!;
    expect(p).toMatchObject({ left: 0, clippedStart: true, clippedEnd: true });
    expect(p.width).toBeCloseTo(1);
  });

  it("returns null for a span entirely outside the columns", () => {
    expect(placeBar(cols, d("2026-01-01"), d("2026-02-01"))).toBeNull();
  });

  it("skips gaps between terms in All terms", () => {
    const all = columnsForAllTerms([TERM_W, TERM, TERM_F], 0);
    const p = placeBar(all, d("2026-03-25"), d("2026-04-10"))!;
    expect(p.left).toBeCloseTo(1 / 3);
    const spanning = placeBar(all, d("2026-05-01"), d("2026-10-01"))!;
    expect(spanning.left).toBeGreaterThan(1 / 3);
    expect(spanning.left + spanning.width).toBeGreaterThan(2 / 3);
    expect(placeBar(all, d("2026-06-20"), d("2026-08-01"))).toBeNull();
    expect(carryLabel(all, d("2026-05-01"), d("2026-10-01"))).toBe("26S into 26F");
    expect(carryLabel(all, d("2026-04-01"), d("2026-05-01"))).toBeNull();
  });

  it("puts the today line inside its week", () => {
    const x = placeDay(cols, d("2026-04-22"))!;
    expect(x).toBeGreaterThan(0.3);
    expect(x).toBeLessThan(0.4);
    expect(placeDay(cols, d("2027-01-01"))).toBeNull();
  });
});

describe("drag snapping", () => {
  const cols = columnsForTerm(TERM, d("2026-04-22"));
  const span = { startMs: d("2026-04-06"), endMs: d("2026-04-19") };

  it("maps pointer position to a column", () => {
    expect(columnIndexAt(cols, 0.01)).toBe(0);
    expect(columnIndexAt(cols, 0.55)).toBe(5);
    expect(columnIndexAt(cols, 2)).toBe(9);
  });

  it("snaps the start edge to the first day of the week under the pointer", () => {
    expect(dragEdge(cols, "start", 0.05, span)).toEqual({ startMs: d("2026-03-30"), endMs: span.endMs });
  });

  it("snaps the end edge to the last day of the week under the pointer", () => {
    expect(dragEdge(cols, "end", 0.45, span)).toEqual({ startMs: span.startMs, endMs: d("2026-05-03") });
  });

  it("refuses an end before the start", () => {
    expect(dragEdge(cols, "end", 0.01, span)).toBeNull();
    expect(dragEdge(cols, "start", 0.95, span)).toBeNull();
  });
});

describe("counts and rows", () => {
  const epics = [{ id: "e1", stories: [{ id: "s1" }, { id: "s2" }] }];
  const tasks = [
    { id: "1", status: "Done" as const, epicId: "e1", storyId: "s1" },
    { id: "2", status: "InProgress" as const, epicId: "e1", storyId: "s1" },
    { id: "3", status: "Done" as const, epicId: "e1", storyId: null },
    { id: "4", status: "Cancelled" as const, epicId: "e1", storyId: "s2" },
    { id: "5", status: "Todo" as const, epicId: "other", storyId: null },
  ];

  it("counts tasks per story, epic and the not-in-a-story bucket, skipping cancelled", () => {
    const c = countTasks(tasks, epics);
    expect(c.stories).toEqual({ s1: { done: 1, total: 2 }, s2: { done: 0, total: 0 } });
    expect(c.epics.e1).toEqual({ done: 2, total: 3 });
    expect(c.unstoried.e1).toEqual({ done: 1, total: 1 });
  });

  const epic: TimelineEpic = {
    id: "e1",
    title: "Onboarding",
    startsAt: "2026-04-06T00:00:00.000Z",
    endsAt: "2026-05-17T00:00:00.000Z",
    stories: [
      {
        id: "s1",
        title: "Sign up",
        description: "As a member, I can sign up.",
        startsAt: "2026-04-06T00:00:00.000Z",
        endsAt: "2026-04-19T00:00:00.000Z",
        tasks: [],
      },
    ],
    tasks: [],
  };
  const sprints = [
    { number: 2, startsOn: d("2026-04-06"), endsOn: d("2026-04-12") },
    { number: 3, startsOn: d("2026-04-13"), endsOn: d("2026-04-19") },
    { number: 4, startsOn: d("2026-04-20"), endsOn: d("2026-04-26") },
  ];
  const rollups = {
    stories: { s1: { computed: "InProgress", override: null, effective: "InProgress" } },
    epics: { e1: { computed: "InProgress", override: null, effective: "Done" } },
  } as never;
  const base = {
    epics: [epic],
    counts: { ...countTasks(tasks, epics) },
    rollups,
    sprints,
    priorities: { s1: "Must" },
    tasks: [
      { id: "1", title: "Form", status: "Done" as const, storyId: "s1", epicId: "e1", owner: "Ada Lovelace", sprintStartsOn: d("2026-04-20"), carryCount: 1 },
    ],
    mutedBeforeMs: null,
  };

  it("uses the rollup status and builds the epic and story rows with labels", () => {
    const [row] = buildEpicRows({ ...base, audience: "team", canEdit: true });
    expect(row).toMatchObject({ tone: "done", statusLabel: "Done", done: 2, total: 3 });
    expect(row!.children[0]).toMatchObject({ title: "Sign up", done: 1, total: 2, tone: "progress" });
  });

  it("drops cancelled epics and mutes epics that ended before the cut", () => {
    const cancelled = { ...epic, id: "e2" };
    const pinned = {
      stories: {},
      epics: { e1: { computed: "InProgress", override: null, effective: "Done" }, e2: { computed: "Todo", override: "Cancelled", effective: "Cancelled" } },
    } as never;
    const rows = buildEpicRows({ ...base, rollups: pinned, epics: [cancelled, epic], audience: "team", canEdit: true, mutedBeforeMs: d("2026-06-01") });
    expect(rows.map((r) => r.id)).toEqual(["e1"]);
    expect(rows[0]!.muted).toBe(true);
  });

  it("gives the team epic card its summary, stories, unstoried line and edit hint", () => {
    const [row] = buildEpicRows({ ...base, audience: "team", canEdit: true });
    expect(row!.hover).toMatchObject({
      kind: "epic",
      kicker: "EPIC",
      summary: "Sprints 2 to 4 · 2 of 3 tasks done",
      unstoried: "Not in a story 1/1",
      hint: "Clicking opens the epic. The ends drag to change its weeks.",
    });
    expect((row!.hover as { stories: unknown[] }).stories).toEqual([{ title: "Sign up", progress: "1/2", tone: "progress" }]);
  });

  it("gives the team story card its kicker, line, meta, owner first name and carry flag", () => {
    const [row] = buildEpicRows({ ...base, audience: "team", canEdit: true });
    expect(row!.children[0]!.hover).toMatchObject({
      kind: "story",
      kicker: "USER STORY · ONBOARDING",
      line: "As a member, I can sign up.",
      meta: "In progress · Sprints 2 to 3 · Must have",
      tasks: [{ title: "Form", owner: "Ada", carried: "From sprint 3" }],
      hint: "Clicking opens the story panel.",
    });
  });

  it("hides the edit hint for team members who cannot edit", () => {
    expect(epicHintFor("team", false)).toBe("Clicking opens the epic.");
  });

  it("keeps edit hints, names, carry flags and the unstoried line out of the partner variant", () => {
    const [row] = buildEpicRows({ ...base, audience: "partner", canEdit: false });
    const epicHover = row!.hover as { hint: string | null; unstoried: string | null };
    const storyHover = row!.children[0]!.hover as { hint: string | null; tasks: unknown[] };
    expect(epicHover.hint).toBeNull();
    expect(epicHover.unstoried).toBeNull();
    expect(storyHover.hint).toBeNull();
    expect(storyHover.tasks).toEqual([]);
    expect(JSON.stringify(row)).not.toContain("Ada");
  });

  it("describes sprint ranges", () => {
    expect(sprintRangeLabel(d("2026-04-06"), d("2026-04-08"), sprints)).toBe("Sprint 2");
    expect(sprintRangeLabel(d("2027-01-01"), d("2027-01-02"), sprints)).toBeNull();
    expect(sprintRangeLabel(null, null, sprints)).toBeNull();
  });
});

describe("milestones and week hover", () => {
  const cols = columnsForTerm(TERM, d("2026-04-22"));

  it("places a lab milestone on its week with the hover content", () => {
    const [m] = milestonesForColumns(
      cols,
      [{ id: "m1", termId: "t1", week: 6, kind: "x", title: "Bug hunt", notes: "Bring a laptop", startsOn: d("2026-05-04"), endsOn: d("2026-05-10") }],
      { t1: "26S" },
    );
    expect(m!.columnKey).toBe("26S:6");
    expect(m!.hover).toEqual({
      kind: "milestone",
      kicker: "LAB MILESTONE · WEEK 6",
      title: "Bug hunt",
      dates: "May 4 to May 10",
      notes: "Bring a laptop",
      footer: "Set by Core for every project this term.",
    });
  });

  it("drops a milestone from another term", () => {
    expect(
      milestonesForColumns(cols, [{ id: "m1", termId: "t2", week: 6, kind: "x", title: "T", notes: null, startsOn: 0, endsOn: 0 }], { t2: "26F" }),
    ).toEqual([]);
  });

  const sprint = { number: 4, startsOn: d("2026-04-20"), endsOn: d("2026-04-26") };
  const tasks = [
    { status: "Done" as const, sprintStartsOn: sprint.startsOn, carriedAt: null },
    { status: "Done" as const, sprintStartsOn: sprint.startsOn, carriedAt: null },
    { status: "Cancelled" as const, sprintStartsOn: sprint.startsOn, carriedAt: null },
    { status: "Todo" as const, sprintStartsOn: d("2026-04-27"), carriedAt: new Date(d("2026-04-26") + 3600_000).toISOString() },
  ];

  it("counts done, moved on and cancelled for the team and says where a click goes", () => {
    expect(weekHover(cols[3]!, sprint, tasks, "team")).toEqual({
      kind: "week",
      kicker: "WEEK 4",
      title: "Week 4",
      dates: "Apr 20 to Apr 26",
      counts: "2 done · 1 moved on · 1 cancelled",
      hint: "Clicking shows this week on the board.",
    });
  });

  it("gives partners dates only", () => {
    expect(weekHover(cols[3]!, sprint, tasks, "partner")).toMatchObject({ counts: null, hint: null });
  });
});

describe("params and this week", () => {
  it("reads zoom and steps through terms", () => {
    expect(parseZoom("all")).toBe("all");
    expect(parseZoom("x")).toBe("term");
    expect(stepTerm(["26W", "26S"], "26W", 1)).toBe("26S");
    expect(stepTerm(["26W", "26S"], "26W", -1)).toBeNull();
    const p = new URLSearchParams("zoom=all");
    applyZoomToParams(p, "term");
    expect(p.has("zoom")).toBe(false);
  });

  it("switches to the board on the clicked sprint, dropping the param for the current one", () => {
    const p = new URLSearchParams("view=timeline&zoom=all");
    applyWeekToBoardParams(p, d("2026-04-13"), d("2026-04-20"));
    expect(p.get("view")).toBeNull();
    expect(p.get("sprint")).toBe("2026-04-13");
    applyWeekToBoardParams(p, d("2026-04-20"), d("2026-04-20"));
    expect(p.has("sprint")).toBe(false);
  });

  it("summarizes the current sprint for partners", () => {
    const sprint = { startsOn: d("2026-04-20"), endsOn: d("2026-04-26") };
    const s = summarizeThisWeek(
      [
        { status: "Done", completedAt: "2026-04-22T15:00:00.000Z" },
        { status: "Done", completedAt: "2026-04-26T23:00:00.000Z" },
        { status: "Done", completedAt: "2026-04-10T15:00:00.000Z" },
        { status: "InProgress", completedAt: null },
        { status: "InReview", completedAt: null },
        { status: "Todo", completedAt: null },
      ],
      sprint,
      [
        { title: "Old", week: 2, startsOn: d("2026-04-06") },
        { title: "Bug hunt", week: 6, startsOn: d("2026-05-04") },
        { title: "Demo", week: 9, startsOn: d("2026-05-25") },
      ],
      d("2026-04-22"),
    );
    expect(s).toEqual({ finished: 2, inProgress: 2, nextMilestone: { title: "Bug hunt", week: 6, startsOn: d("2026-05-04") } });
  });

  it("has nothing finished and no milestone outside a sprint", () => {
    expect(summarizeThisWeek([{ status: "Done", completedAt: "2026-04-22T00:00:00.000Z" }], null, [], 0)).toEqual({
      finished: 0,
      inProgress: 0,
      nextMilestone: null,
    });
  });
});

describe("epicsInTerm", () => {
  const term = { code: "26F", startsAt: "2026-09-14", endsAt: "2026-11-24" };
  const epic = (startsAt: string | null, endsAt: string | null, stories: { startsAt: string; endsAt: string }[] = []) =>
    ({ startsAt, endsAt, stories }) as never;

  it("keeps epics whose span touches the term and drops the rest", () => {
    const inTerm = epic("2026-11-01", "2026-12-05");
    const past = epic("2026-06-01", "2026-08-01");
    const future = epic("2027-01-05", "2027-02-01");
    expect(epicsInTerm([inTerm, past, future], term)).toEqual([inTerm]);
  });

  it("falls back to story dates when the epic has none", () => {
    const viaStories = epic(null, null, [{ startsAt: "2026-10-01", endsAt: "2026-10-20" }]);
    const outside = epic(null, null, [{ startsAt: "2027-01-01", endsAt: "2027-01-20" }]);
    expect(epicsInTerm([viaStories, outside], term)).toEqual([viaStories]);
  });

  it("keeps fully unscheduled epics and everything when no term is picked", () => {
    const unscheduled = epic(null, null);
    const past = epic("2026-06-01", "2026-08-01");
    expect(epicsInTerm([unscheduled, past], term)).toEqual([unscheduled]);
    expect(epicsInTerm([unscheduled, past], null)).toEqual([unscheduled, past]);
  });
});
