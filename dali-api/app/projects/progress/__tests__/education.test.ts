import { describe, expect, it } from "vitest";
import { deadlineSuggestions, deadlineValueFor, educationDefaultMs, nextSessionCaption, type DeadlineContext } from "../deadline";
import { buildDeadlineContext } from "../DeadlinePicker";
import { NO_OFFERING, nextSessionMs, offeringPickerOptions, sessionCounts } from "../offerings";
import { DEFAULT_DUE, applyDue, defaultDisplayPrefs, applyDueToParams, parseDue, usesDueFilter, parseFilters, filterFields, listColumns, groupOptions } from "../state";
import { applyZoomToParams, parseZoom, applyOfferingToBoardParams } from "../timeline/params";
import { NO_OFFERING_ROW, buildOfferingRows, yearTimelineColumns } from "../timeline/offerings";
import { defaultDeadline, initialForm, withOffering, withStatus, createBody, type SeedContext } from "../new-task/form";
import { buildGroups, effectiveGroup, planDrop } from "../board/model";
import { buildListLookups, sortListTasks } from "../list/list-model";
import { cardFieldOptions } from "../toolbar-options";
import type { OfferingOption } from "~/projects/lib/task-board";
import type { ProgressBoardData, ProgressTask } from "../types";

const DAY = 86_400_000;
const d = (y: number, m: number, day: number) => Date.UTC(y, m - 1, day);
const today = d(2026, 11, 2);

const offerings: OfferingOption[] = [
  { id: "o1", name: "Intro to Design", type: "Miniseries", status: "Published", startsOn: "2026-10-05", endsOn: "2026-11-20", sessions: ["2026-10-05", "2026-10-19", "2026-11-04", "2026-11-18"], thisTerm: true },
  { id: "o2", name: "Figma workshop", type: "Workshop", status: "Draft", startsOn: "2026-11-10", endsOn: "2026-11-10", sessions: ["2026-11-10"], thisTerm: true },
  { id: "o3", name: "Winter fellowship", type: "Fellowship", status: "Published", startsOn: "2027-01-10", endsOn: "2027-02-20", sessions: [], thisTerm: false },
];

function task(over: Partial<ProgressTask> & { id: string }): ProgressTask {
  return {
    title: over.id,
    description: null,
    status: "Todo",
    priority: "Normal",
    position: 0,
    dueAt: null,
    startsAt: null,
    epicId: null,
    storyId: null,
    dependsOn: [],
    checklist: null,
    assignees: [],
    domain: null,
    githubIssueUrl: null,
    githubIssueNumber: null,
    files: [],
    commentCount: 0,
    createdBy: { id: "u1", name: "Ada" },
    createdAt: "",
    activityAt: "",
    hasUnread: false,
    sprintStartsOn: null,
    carryCount: 0,
    carriedAt: null,
    completedAt: null,
    dueAtDefault: false,
    offeringId: null,
    ...over,
  } as ProgressTask;
}

describe("Due filter", () => {
  const monday = d(2026, 11, 2);
  const due = (offset: number) => new Date(monday + offset * DAY).toISOString();
  const tasks = [
    task({ id: "overdue", dueAt: due(-3) }),
    task({ id: "sunday", dueAt: due(6) }),
    task({ id: "nextMonday", dueAt: due(7) }),
    task({ id: "inTwoWeeks", dueAt: due(14) }),
    task({ id: "later", dueAt: due(15) }),
    task({ id: "undated" }),
    task({ id: "done", status: "Done", dueAt: due(1) }),
  ];
  const ids = (list: { id: string }[]) => list.map((t) => t.id);

  it("defaults to this week and overdue", () => {
    expect(parseDue(null)).toBe("week");
    expect(parseDue("nonsense")).toBe(DEFAULT_DUE);
    expect(parseDue("two-weeks")).toBe("two-weeks");
    expect(parseDue("all")).toBe("all");
  });

  it("only applies to the Education board", () => {
    expect(usesDueFilter("EducationBoard")).toBe(true);
    expect(usesDueFilter("Standard")).toBe(false);
    expect(usesDueFilter("CoreBoard")).toBe(false);
  });

  it("this week keeps overdue work through Sunday, undated tasks and done tasks in range", () => {
    expect(ids(applyDue(tasks, "week", monday))).toEqual(["overdue", "sunday", "undated", "done"]);
  });

  it("next two weeks looks forward from today and drops overdue work", () => {
    expect(ids(applyDue(tasks, "two-weeks", monday))).toEqual(["sunday", "nextMonday", "inTwoWeeks", "undated", "done"]);
  });

  it("all open drops finished tasks and keeps every due date", () => {
    expect(ids(applyDue(tasks, "all", monday))).toEqual(["overdue", "sunday", "nextMonday", "inTwoWeeks", "later", "undated"]);
  });

  it("writes the default as no param", () => {
    const p = new URLSearchParams("due=all&view=list");
    applyDueToParams(p, "week");
    expect(p.toString()).toBe("view=list");
    applyDueToParams(p, "two-weeks");
    expect(p.get("due")).toBe("two-weeks");
  });
});

describe("Education board shape", () => {
  it("groups, filters and list columns follow the spec", () => {
    expect(groupOptions("EducationBoard")).toEqual(["status", "offering", "owner"]);
    expect(filterFields("EducationBoard")).toEqual(["owner", "offering", "overdue", "dependencies"]);
    expect(listColumns("EducationBoard")).toEqual(["offering", "status", "deadline", "owner", "blockedBy"]);
    expect(listColumns("EducationBoard")).not.toContain("sprint");
    expect(cardFieldOptions("EducationBoard").map((f) => f.key)).toEqual(["parent", "owner", "deadline"]);
  });

  it("filters to blocked tasks and keeps the Blocked by column off until asked for", () => {
    expect(parseFilters(new URLSearchParams("deps=blocked"), "EducationBoard").dependencies).toBe("blocked");
    expect(defaultDisplayPrefs("EducationBoard").columns.blockedBy).toBe(false);
  });

  it("reads the offering filter from the URL", () => {
    expect(parseFilters(new URLSearchParams("offering=o1"), "EducationBoard").offering).toBe("o1");
    expect(parseFilters(new URLSearchParams("offering=o1"), "Standard").offering).toBeNull();
  });
});

describe("offering grouping", () => {
  const tasks = [
    task({ id: "a", offeringId: "o1", position: 1 }),
    task({ id: "b", offeringId: "o1", position: 0 }),
    task({ id: "c", offeringId: "o2" }),
    task({ id: "d" }),
    task({ id: "e", offeringId: "gone" }),
  ];
  const picker = offerings.filter((o) => o.thisTerm).map((o) => ({ id: o.id, name: o.name }));

  it("is only effective on the Education board", () => {
    expect(effectiveGroup("offering", "EducationBoard")).toBe("offering");
    expect(effectiveGroup("offering", "Standard")).toBe("status");
  });

  it("builds a column per used offering and a No offering column", () => {
    const groups = buildGroups({ tasks, kind: "offering", showEmpty: false, showDone: true, stories: [], offerings: picker, members: [] });
    expect(groups.map((g) => [g.key, g.label, g.cards.map((c) => c.id)])).toEqual([
      ["offering:o1", "Intro to Design", ["b", "a"]],
      ["offering:o2", "Figma workshop", ["c"]],
      ["offering:none", "No offering", ["d", "e"]],
    ]);
  });

  it("shows empty offering columns only when asked", () => {
    const groups = buildGroups({ tasks: [task({ id: "d" })], kind: "offering", showEmpty: true, showDone: true, stories: [], offerings: picker, members: [] });
    expect(groups.map((g) => g.key)).toEqual(["offering:o1", "offering:o2", "offering:none"]);
  });

  it("plans a drop that writes only the offering", () => {
    expect(planDrop({ kind: "offering", task: task({ id: "d" }), fromKey: "offering:none", toKey: "offering:o1" })).toEqual({
      type: "offering",
      offeringId: "o1",
    });
    expect(planDrop({ kind: "offering", task: task({ id: "a", offeringId: "o1" }), fromKey: "offering:o1", toKey: "offering:none" })).toEqual({
      type: "offering",
      offeringId: null,
    });
    expect(planDrop({ kind: "offering", task: task({ id: "a", offeringId: "o1" }), fromKey: "offering:o2", toKey: "offering:o1" })).toBeNull();
  });
});

describe("list offering column", () => {
  it("sorts by offering name with unlinked tasks last", () => {
    const lookups = buildListLookups({ stories: [], epics: [], offerings }, []);
    const sorted = sortListTasks(
      [task({ id: "none" }), task({ id: "figma", offeringId: "o2" }), task({ id: "intro", offeringId: "o1" })],
      { key: "offering", dir: "asc" },
      lookups,
    );
    expect(sorted.map((t) => t.id)).toEqual(["figma", "intro", "none"]);
  });
});

describe("offering helpers", () => {
  it("offers this term's offerings and No offering only", () => {
    const opts = offeringPickerOptions(offerings);
    expect(opts.map((o) => o.value)).toEqual([NO_OFFERING, "o1", "o2"]);
    expect(opts.map((o) => o.label)).toEqual(["No offering", "Intro to Design", "Figma workshop"]);
  });

  it("keeps an already linked offering visible even when it is not this term", () => {
    expect(offeringPickerOptions(offerings, "o3").map((o) => o.value)).toEqual([NO_OFFERING, "o1", "o2", "o3"]);
  });

  it("counts held and upcoming sessions from today", () => {
    expect(sessionCounts(offerings[0]!.sessions, today)).toEqual({ held: 2, upcoming: 2 });
    expect(nextSessionMs(offerings[0]!.sessions, today)).toBe(d(2026, 11, 4));
    expect(nextSessionMs([], today)).toBeNull();
  });
});

describe("deadline suggestions with sessions", () => {
  const ctx = (over: Partial<DeadlineContext> = {}): DeadlineContext => ({
    anchor: "None",
    todayMs: today,
    sprint: null,
    nextSprint: null,
    milestones: [],
    termEndMs: d(2026, 12, 4),
    ...over,
  });
  const sessions = offerings[0]!.sessions.map((s) => Date.parse(`${s}T00:00:00Z`));

  it("adds Before next session and After the last session", () => {
    const labels = deadlineSuggestions(ctx({ sessions })).map((s) => s.label);
    expect(labels).toEqual(["Before next session", "End of this week", "End of next week", "After the last session", "End of term"]);
  });

  it("puts the day before the next session first", () => {
    const first = deadlineSuggestions(ctx({ sessions }))[0]!;
    expect(first.dateMs).toBe(d(2026, 11, 3));
  });

  it("falls back to today when the next session is today or tomorrow", () => {
    const first = deadlineSuggestions(ctx({ sessions: [today] }))[0]!;
    expect(first.dateMs).toBe(today);
  });

  it("leaves them out without an offering", () => {
    expect(deadlineSuggestions(ctx()).map((s) => s.label)).toEqual(["End of this week", "End of next week", "End of term"]);
  });

  it("ignores sessions that are already over", () => {
    const past = [d(2026, 10, 5)];
    expect(deadlineSuggestions(ctx({ sessions: past })).map((s) => s.label)).not.toContain("Before next session");
    expect(deadlineSuggestions(ctx({ sessions: past })).map((s) => s.label)).not.toContain("After the last session");
  });

  it("matches the server default: day before the next session, else end of the week", () => {
    expect(educationDefaultMs(sessions, today)).toBe(d(2026, 11, 3));
    expect(educationDefaultMs([], today)).toBe(d(2026, 11, 8));
  });

  it("marks the default pick as a default deadline", () => {
    const c = ctx({ sessions, defaultMs: educationDefaultMs(sessions, today) });
    expect(deadlineValueFor(d(2026, 11, 3), c).dueAtDefault).toBe(true);
    expect(deadlineValueFor(d(2026, 11, 8), c).dueAtDefault).toBe(false);
  });

  it("captions a deadline set before the next session", () => {
    expect(nextSessionCaption(new Date(d(2026, 11, 3)).toISOString(), sessions, today)).toBe("before next session");
    expect(nextSessionCaption(new Date(d(2026, 11, 8)).toISOString(), sessions, today)).toBeNull();
    expect(nextSessionCaption(null, sessions, today)).toBeNull();
    expect(nextSessionCaption(new Date(d(2026, 11, 3)).toISOString(), [], today)).toBeNull();
  });
});

function eduData(): ProgressBoardData {
  return {
    boardKind: "EducationBoard",
    projectId: "edu",
    projectName: "Education",
    teamSizes: {},
    anchor: "None",
    weekday: null,
    meetingId: null,
    todayMs: today,
    terms: [],
    currentTermId: null,
    currentSprintStart: null,
    canEditSettings: false,
    meetingOptions: [],
    labMilestones: [],
    members: [],
    rollups: { stories: {}, epics: {} },
    taskFields: {},
    educationTerm: { code: "26F", startMs: d(2026, 9, 14), endMs: d(2026, 12, 4) },
  };
}

describe("new task on the Education board", () => {
  const ctx = (): SeedContext => ({
    data: eduData(),
    options: { stories: [], offerings },
    currentUserId: "u1",
    selectedSprintStart: null,
    panelStoryId: null,
  });

  it("defaults the deadline to the end of the week with no offering", () => {
    const form = initialForm({}, ctx());
    expect(form.offeringId).toBeNull();
    expect(form.deadline).toEqual({ dueAt: new Date(d(2026, 11, 8)).toISOString(), dueAtDefault: true });
  });

  it("moves the default deadline to the day before the chosen offering's next session", () => {
    const form = withOffering(initialForm({}, ctx()), "o1", ctx());
    expect(form.offeringId).toBe("o1");
    expect(form.deadline).toEqual({ dueAt: new Date(d(2026, 11, 3)).toISOString(), dueAtDefault: true });
  });

  it("seeds the offering from where the dialog was opened", () => {
    const form = initialForm({ offeringId: "o1" }, ctx());
    expect(form.deadline.dueAt).toBe(new Date(d(2026, 11, 3)).toISOString());
  });

  it("keeps a deadline the person picked when the offering changes", () => {
    const picked = { ...initialForm({}, ctx()), deadline: { dueAt: new Date(d(2026, 11, 20)).toISOString(), dueAtDefault: false } };
    expect(withOffering(picked, "o1", ctx()).deadline).toEqual(picked.deadline);
  });

  it("returns to the end of the week when the offering is cleared", () => {
    const withIt = withOffering(initialForm({}, ctx()), "o1", ctx());
    expect(withOffering(withIt, null, ctx()).deadline.dueAt).toBe(new Date(d(2026, 11, 8)).toISOString());
  });

  it("recomputes the default from the offering when leaving Backlog", () => {
    const backlog = withStatus(withOffering(initialForm({}, ctx()), "o1", ctx()), "Backlog", ctx());
    expect(backlog.deadline).toEqual({ dueAt: null, dueAtDefault: false });
    expect(withStatus(backlog, "Todo", ctx()).deadline.dueAt).toBe(new Date(d(2026, 11, 3)).toISOString());
  });

  it("sends the offering but leaves a default deadline for the server to set", () => {
    const form = { ...withOffering(initialForm({ ownerId: "u1" }, ctx()), "o1", ctx()), title: "Print handouts" };
    const body = createBody(form);
    expect(body.offeringId).toBe("o1");
    expect(body).not.toHaveProperty("dueAt");
  });

  it("builds a deadline context with the offering's sessions and the term end", () => {
    const c = buildDeadlineContext(eduData(), null, offerings[0]);
    expect(c.anchor).toBe("None");
    expect(c.termEndMs).toBe(d(2026, 12, 4));
    expect(c.sessions).toHaveLength(4);
    expect(defaultDeadline(eduData(), "Todo", null, offerings[0]).dueAtDefault).toBe(true);
  });
});

describe("Education timeline", () => {
  const tasks = [
    task({ id: "a", offeringId: "o1" }),
    task({ id: "b", offeringId: "o1", status: "Done" }),
    task({ id: "c", offeringId: "o1", status: "InProgress" }),
    task({ id: "d" }),
  ];
  const timelineOfferings = offerings.map((o) => ({
    id: o.id,
    title: o.name,
    type: o.type,
    status: o.status,
    iconEmoji: null,
    startsOn: o.startsOn,
    endsOn: o.endsOn,
    sessions: o.sessions.map((date, i) => ({ id: `${o.id}-${i}`, sequence: i + 1, title: null, date })),
  }));

  it("builds a row per offering plus a No offering row", () => {
    const rows = buildOfferingRows({ offerings: timelineOfferings, tasks, todayMs: today });
    expect(rows.map((r) => r.id)).toEqual(["o1", "o2", "o3", NO_OFFERING_ROW]);
    expect(rows[0]!.subtitle).toBe("Miniseries · 2 open tasks");
    expect(rows.at(-1)!.subtitle).toBe("1 open task");
  });

  it("marks sessions before today as held and the rest as upcoming", () => {
    const [intro] = buildOfferingRows({ offerings: timelineOfferings, tasks, todayMs: today });
    expect(intro!.dots.map((x) => x.held)).toEqual([true, true, false, false]);
  });

  it("spans a miniseries and shows a workshop as a single dot with no bar", () => {
    const rows = buildOfferingRows({ offerings: timelineOfferings, tasks, todayMs: today });
    expect(rows[0]!.bar).toBe(true);
    expect(rows[0]!.startMs).toBe(d(2026, 10, 5));
    expect(rows[0]!.endMs).toBe(d(2026, 11, 20));
    expect(rows[1]!.bar).toBe(false);
    expect(rows[1]!.dots).toHaveLength(1);
    expect(rows[1]!.draft).toBe(true);
  });

  it("limits rows to the shown term", () => {
    const rows = buildOfferingRows({
      offerings: timelineOfferings,
      tasks,
      todayMs: today,
      window: { fromMs: d(2026, 9, 14), toMs: d(2026, 12, 4) },
    });
    expect(rows.map((r) => r.id)).toEqual(["o1", "o2", NO_OFFERING_ROW]);
  });

  it("describes an offering on hover", () => {
    const [intro, workshop] = buildOfferingRows({ offerings: timelineOfferings, tasks, todayMs: today });
    expect(intro!.hover).toMatchObject({
      kind: "offering",
      kicker: "MINISERIES",
      title: "Intro to Design",
      dates: "Oct 5 to Nov 20",
      sessions: "2 held · 2 upcoming",
      openTasks: "2 open tasks",
      draft: false,
    });
    expect(workshop!.hover).toMatchObject({ kicker: "WORKSHOP", dates: "Nov 10", sessions: "0 held · 1 upcoming", draft: true });
  });

  it("builds Year columns from the academic year with Interim gaps", () => {
    const cols = yearTimelineColumns(
      [
        { key: "term:f", kind: "Term", label: "26F", termId: "f", startsOn: "2026-09-14", endsOn: "2026-12-04" },
        { key: "interim:f:w", kind: "Interim", label: "Interim", termId: null, startsOn: "2026-12-05", endsOn: "2027-01-03" },
        { key: "term:w", kind: "Term", label: "27W", termId: "w", startsOn: "2027-01-04", endsOn: "2027-03-12" },
      ],
      today,
    );
    expect(cols.map((c) => c.label)).toEqual(["26F", "Interim", "27W"]);
    expect(cols.map((c) => c.current)).toEqual([true, false, false]);
    expect(cols.every((c) => c.week === null)).toBe(true);
    expect(cols[0]!.weight).toBe(82);
  });

  it("zooms Term and Year on Education and All terms elsewhere", () => {
    expect(parseZoom("year", "EducationBoard")).toBe("year");
    expect(parseZoom("all", "EducationBoard")).toBe("term");
    expect(parseZoom("year")).toBe("term");
    const p = new URLSearchParams();
    applyZoomToParams(p, "year");
    expect(p.get("zoom")).toBe("year");
    applyZoomToParams(p, "term");
    expect(p.has("zoom")).toBe(false);
  });

  it("filters the board to an offering when its row is clicked", () => {
    const p = new URLSearchParams("view=timeline&zoom=year");
    applyOfferingToBoardParams(p, "o1");
    expect(p.get("offering")).toBe("o1");
    expect(p.has("view")).toBe(false);
  });
});
