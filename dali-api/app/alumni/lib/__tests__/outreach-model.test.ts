import { describe, expect, it } from "vitest";
import type { ProgressTask } from "~/projects/progress/types";
import {
  buildOutreachGroups,
  classYearLabel,
  daysSince,
  declineWarning,
  emailChip,
  filledCount,
  formatInitiativeDates,
  liveInitiatives,
  lastEmailSortValue,
  openRoleLabel,
  openRoles,
  openSlots,
  outreachTitle,
  pickerOptions,
  planOutreachDrop,
  sortInitiatives,
  alumNameOf,
  noMatchTitle,
  type OutreachInitiative,
  type OutreachRole,
} from "../outreach-model";
import type { RosterRow } from "../roster-rows";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1, 12);

const role = (id: string, over: Partial<OutreachRole> = {}): OutreachRole => ({
  id,
  epicId: "e1",
  title: id,
  slots: null,
  done: 0,
  checklist: null,
  ...over,
});

const initiative = (id: string, over: Partial<OutreachInitiative> = {}): OutreachInitiative => ({
  id,
  title: id,
  startsAt: null,
  endsAt: null,
  ownerId: null,
  ownerName: null,
  communityEventId: null,
  scheduledMeetingId: null,
  linkLabel: null,
  roles: [],
  ...over,
});

const card = (id: string, over: Partial<ProgressTask> = {}): ProgressTask =>
  ({
    id,
    title: `${id} · Panelist`,
    status: "Todo",
    position: 0,
    assignees: [],
    epicId: "e1",
    storyId: "r1",
    outreach: { alumId: id, lastContactedAt: null },
    ...over,
  }) as ProgressTask;

describe("open slot math", () => {
  it("treats null slots as one", () => {
    expect(openSlots(null, 0)).toBe(1);
    expect(openSlots(null, 1)).toBe(0);
  });

  it("never goes below zero when more are confirmed than there are slots", () => {
    expect(openSlots(2, 5)).toBe(0);
    expect(filledCount(2, 5)).toBe(2);
    expect(openSlots(5, 2)).toBe(3);
  });

  it("labels an open role with its count", () => {
    const initiativeRow = initiative("e1", { roles: [role("Panelist", { slots: 3, done: 1 })] });
    const [open] = openRoles([initiativeRow]);
    expect(openRoleLabel(open!)).toBe("Panelist · 2 open");
  });

  it("lists only roles with open slots, scoped to one initiative on request", () => {
    const list = [
      initiative("e1", { roles: [role("a", { done: 1 }), role("b")] }),
      initiative("e2", { roles: [role("c")] }),
    ];
    expect(openRoles(list).map((r) => r.role.id)).toEqual(["b", "c"]);
    expect(openRoles(list, { initiativeId: "e2" }).map((r) => r.role.id)).toEqual(["c"]);
  });
});

describe("card text", () => {
  it("builds the synced title and class year label", () => {
    expect(outreachTitle("Ada Lovelace", "Panelist")).toBe("Ada Lovelace · Panelist");
    expect(classYearLabel(2024)).toBe("'24");
    expect(classYearLabel(null)).toBe("");
  });

  it("falls back to the title when the alum is not on the roster", () => {
    expect(alumNameOf(card("x", { title: "Ada Lovelace · Panelist" }), new Map())).toBe("Ada Lovelace");
  });
});

describe("days since email", () => {
  it("counts whole days and ignores a missing contact", () => {
    expect(daysSince(new Date(NOW - 3 * DAY - 1000).toISOString(), NOW)).toBe(3);
    expect(daysSince(null, NOW)).toBeNull();
  });

  it("shows the chip only on Asked cards and marks it stale past 10 days", () => {
    const at = (days: number) => new Date(NOW - days * DAY).toISOString();
    expect(emailChip(card("a", { status: "InProgress", outreach: { alumId: "a", lastContactedAt: at(10) } }), NOW)).toEqual({ days: 10, stale: false });
    expect(emailChip(card("a", { status: "InProgress", outreach: { alumId: "a", lastContactedAt: at(11) } }), NOW)).toEqual({ days: 11, stale: true });
    expect(emailChip(card("a", { status: "Todo", outreach: { alumId: "a", lastContactedAt: at(11) } }), NOW)).toBeNull();
    expect(emailChip(card("a", { status: "InProgress" }), NOW)).toBeNull();
  });

  it("sorts never-emailed cards as empty", () => {
    expect(lastEmailSortValue(card("a"))).toBeNull();
    expect(lastEmailSortValue(card("a", { outreach: { alumId: "a", lastContactedAt: "2026-11-01T00:00:00.000Z" } }))).toBe(Date.UTC(2026, 10, 1));
  });
});

describe("initiatives", () => {
  it("orders by start date with undated last", () => {
    const list = [
      initiative("undated"),
      initiative("late", { startsAt: "2027-02-01T00:00:00.000Z" }),
      initiative("early", { startsAt: "2027-01-01T00:00:00.000Z" }),
    ];
    expect(sortInitiatives(list).map((i) => i.id)).toEqual(["early", "late", "undated"]);
  });

  it("formats a day or a range", () => {
    expect(formatInitiativeDates({ startsAt: "2027-01-27T00:00:00.000Z", endsAt: "2027-01-27T00:00:00.000Z" })).toBe("Jan 27");
    expect(formatInitiativeDates({ startsAt: "2027-01-27T00:00:00.000Z", endsAt: "2027-02-03T00:00:00.000Z" })).toBe("Jan 27 to Feb 3");
    expect(formatInitiativeDates({ startsAt: null, endsAt: null })).toBeNull();
  });
});

describe("board groups", () => {
  const initiatives = [
    initiative("e1", { startsAt: "2027-01-01T00:00:00.000Z", roles: [role("r1", { slots: 2, done: 1 })] }),
    initiative("e2", { startsAt: "2027-02-01T00:00:00.000Z", roles: [role("r2")] }),
  ];
  const base = { showDeclined: true, showEmpty: false, initiatives, members: [] };

  it("by status shows the four outreach columns, open roles on top of Not asked, and a Declined rail", () => {
    const tasks = [card("a"), card("b", { status: "Cancelled" }), card("c", { status: "Done" })];
    const groups = buildOutreachGroups({ ...base, tasks, kind: "status" });
    expect(groups.map((g) => g.label)).toEqual(["Not asked", "Asked", "Replied", "Confirmed", "Declined"]);
    expect(groups[0]!.openRoles.map((r) => r.role.id)).toEqual(["r1", "r2"]);
    expect(groups[1]!.openRoles).toEqual([]);
  });

  it("hides only Declined when Show declined is off, keeping Confirmed", () => {
    const tasks = [card("b", { status: "Cancelled" }), card("c", { status: "Done" })];
    const groups = buildOutreachGroups({ ...base, tasks, kind: "status", showDeclined: false });
    expect(groups.map((g) => g.label)).toEqual(["Not asked", "Asked", "Replied", "Confirmed"]);
    expect(groups.find((g) => g.label === "Confirmed")!.cards.map((t) => t.id)).toEqual(["c"]);
  });

  it("by initiative gives one column per initiative with open roles in their own column and declined last", () => {
    const tasks = [
      card("a", { epicId: "e1", status: "Cancelled", position: 0 }),
      card("b", { epicId: "e1", position: 5 }),
      card("c", { epicId: "e2" }),
    ];
    const groups = buildOutreachGroups({ ...base, tasks, kind: "initiative" });
    expect(groups.map((g) => g.key)).toEqual(["initiative:e1", "initiative:e2"]);
    expect(groups[0]!.cards.map((t) => t.id)).toEqual(["b", "a"]);
    expect(groups[0]!.openRoles.map((r) => r.role.id)).toEqual(["r1"]);
    expect(groups[1]!.openRoles.map((r) => r.role.id)).toEqual(["r2"]);
  });

  it("by initiative keeps every initiative column, even empty ones, and hides declined when off", () => {
    const filled = [initiative("e1", { roles: [role("r1", { done: 1 })] }), initiative("e2")];
    for (const showEmpty of [false, true]) {
      const groups = buildOutreachGroups({
        tasks: [card("a", { status: "Cancelled" })],
        kind: "initiative",
        showDeclined: false,
        showEmpty,
        initiatives: filled,
        members: [],
      });
      expect(groups.map((g) => g.key)).toEqual(["initiative:e1", "initiative:e2"]);
      expect(groups.every((g) => g.cards.length === 0 && g.openRoles.length === 0)).toBe(true);
    }
  });

  it("leaves archived initiatives and roles out of open roles", () => {
    const list = [
      initiative("e1", { roles: [role("r1"), role("r2", { archived: true })] }),
      initiative("e2", { archived: true, roles: [role("r3", { archived: true })] }),
    ];
    expect(openRoles(list).map((r) => r.role.id)).toEqual(["r1"]);
    expect(liveInitiatives(list).map((i) => [i.id, i.roles.map((r) => r.id)])).toEqual([["e1", ["r1"]]]);
  });

  it("by initiative shows an archived initiative only while it still has cards, flagged as archived", () => {
    const list = [initiative("e1", { roles: [role("r1")] }), initiative("e2", { archived: true, roles: [role("r2", { archived: true })] })];
    const empty = buildOutreachGroups({ ...base, initiatives: list, tasks: [], kind: "initiative" });
    expect(empty.map((g) => g.key)).toEqual(["initiative:e1"]);
    const withCard = buildOutreachGroups({ ...base, initiatives: list, tasks: [card("a", { epicId: "e2", storyId: "r2" })], kind: "initiative" });
    expect(withCard.map((g) => [g.key, g.archived ?? false])).toEqual([
      ["initiative:e1", false],
      ["initiative:e2", true],
    ]);
    expect(withCard[1]!.cards.map((t) => t.id)).toEqual(["a"]);
    expect(withCard[1]!.openRoles).toEqual([]);
  });

  it("by initiative shows only the chosen initiative", () => {
    const groups = buildOutreachGroups({ ...base, tasks: [], kind: "initiative", initiativeId: "e2" });
    expect(groups.map((g) => g.key)).toEqual(["initiative:e2"]);
  });

  it("by status keeps all four columns when there are no cards and Show empty groups is off", () => {
    for (const showEmpty of [false, true]) {
      const groups = buildOutreachGroups({ ...base, tasks: [], kind: "status", showEmpty, showDeclined: false });
      expect(groups.map((g) => g.label)).toEqual(["Not asked", "Asked", "Replied", "Confirmed"]);
    }
  });

  it("by owner with no cards shows No owner holding the open roles", () => {
    const groups = buildOutreachGroups({ ...base, tasks: [], kind: "owner", showEmpty: false, members: [{ id: "u1", name: "Ada" }] });
    expect(groups.map((g) => g.label)).toEqual(["No owner"]);
    expect(groups[0]!.openRoles.map((r) => r.role.id)).toEqual(["r1", "r2"]);
  });

  it("by owner keeps No owner on an empty board with every role filled", () => {
    const filled = [initiative("e1", { roles: [role("r1", { done: 1 })] })];
    const groups = buildOutreachGroups({ ...base, initiatives: filled, tasks: [], kind: "owner", showEmpty: false });
    expect(groups.map((g) => g.label)).toEqual(["No owner"]);
    expect(groups[0]!.openRoles).toEqual([]);
  });

  it("scopes open roles to the chosen initiative", () => {
    const groups = buildOutreachGroups({ ...base, tasks: [], kind: "status", initiativeId: "e2" });
    expect(groups[0]!.openRoles.map((r) => r.role.id)).toEqual(["r2"]);
  });

  it("by owner puts open roles under No owner and drops an empty No owner once others have cards", () => {
    const members = [{ id: "u1", name: "Ada Lovelace" }];
    const tasks = [card("a", { assignees: [{ id: "u1", name: "Ada Lovelace" }] })];
    const groups = buildOutreachGroups({ ...base, tasks, kind: "owner", members });
    expect(groups.map((g) => g.label)).toEqual(["Ada Lovelace", "No owner"]);
    expect(groups[0]!.openRoles).toEqual([]);
    expect(groups[1]!.openRoles.map((r) => r.role.id)).toEqual(["r1", "r2"]);
    const filled = [initiative("e1", { roles: [role("r1", { done: 1 })] })];
    expect(buildOutreachGroups({ ...base, initiatives: filled, tasks, kind: "owner", members }).map((g) => g.label)).toEqual(["Ada Lovelace"]);
  });
});

describe("drops", () => {
  const task = card("a", { assignees: [{ id: "u1", name: "Ada" }] });

  it("rejects a drop between initiative columns", () => {
    expect(planOutreachDrop({ kind: "initiative", task, fromKey: "initiative:e1", toKey: "initiative:e2" })).toBeNull();
  });

  it("plans a status move and ignores a drop on the same column", () => {
    expect(planOutreachDrop({ kind: "status", task, fromKey: "Todo", toKey: "InProgress" })).toEqual({ type: "status", status: "InProgress" });
    expect(planOutreachDrop({ kind: "status", task, fromKey: "Todo", toKey: "Todo" })).toBeNull();
  });

  it("moves an owner between owner columns", () => {
    expect(planOutreachDrop({ kind: "owner", task, fromKey: "owner:u1", toKey: "owner:u2" })).toEqual({
      type: "owner",
      assigneeIds: ["u2"],
    });
    expect(planOutreachDrop({ kind: "owner", task, fromKey: "owner:u1", toKey: "owner:none" })).toEqual({ type: "owner", assigneeIds: [] });
  });
});

describe("person picker", () => {
  const row = (id: string, over: Partial<RosterRow> = {}): RosterRow => ({
    id,
    name: id,
    classYear: 2024,
    city: "Boston",
    stage: "notInvited",
    contactEmail: null,
    dartmouthOnly: false,
    batch: null,
    inviteSentAt: null,
    inviteUsedAt: null,
    inviteExpiresAt: null,
    lastActiveAt: null,
    ...over,
  });
  const declines = [{ alumId: "ada", storyId: "r1", epicId: "e1", label: "Panelist · Winter meetup" }];

  it("warns when the alum declined the same role or the same initiative", () => {
    expect(declineWarning(declines, "ada", { storyId: "r1", epicId: null })).toBe("Declined Panelist · Winter meetup");
    expect(declineWarning(declines, "ada", { storyId: null, epicId: "e1" })).toBe("Declined Panelist · Winter meetup");
    expect(declineWarning(declines, "ada", { storyId: "r9", epicId: "e9" })).toBeNull();
    expect(declineWarning(declines, "grace", { storyId: "r1", epicId: "e1" })).toBeNull();
  });

  it("lists class year and city with the warning and leaves taken alumni out", () => {
    const options = pickerOptions([row("ada"), row("grace")], declines, { storyId: "r1", epicId: "e1" }, new Set(["grace"]));
    expect(options).toEqual([{ value: "ada", label: "ada", detail: "'24 · Boston", warning: "Declined Panelist · Winter meetup" }]);
  });
});

describe("noMatchTitle", () => {
  it("quotes the query, or names the filters when there is none", () => {
    expect(noMatchTitle("sri")).toBe("No alumni match “sri”");
    expect(noMatchTitle("")).toBe("No alumni match these filters");
  });
});
