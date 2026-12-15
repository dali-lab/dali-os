import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROSTER_SORT,
  NO_ROSTER_FILTERS,
  classYearOptions,
  copyableEmails,
  filterRosterRows,
  nextRosterSort,
  parseClassYear,
  parseRosterStage,
  planSelection,
  sortRosterRows,
  type RosterRow,
} from "../roster-rows";

const row = (id: string, over: Partial<RosterRow> = {}): RosterRow => ({
  id,
  name: id,
  classYear: 2024,
  city: null,
  stage: "notInvited",
  contactEmail: `${id.toLowerCase()}@example.edu`,
  dartmouthOnly: false,
  batch: null,
  inviteSentAt: null,
  inviteUsedAt: null,
  inviteExpiresAt: null,
  lastActiveAt: null,
  ...over,
});

const ids = (rows: RosterRow[]) => rows.map((r) => r.id);

describe("filterRosterRows", () => {
  const rows = [
    row("Ada", { classYear: 2022, stage: "onboarded" }),
    row("Grace", { classYear: 2024, stage: "invited" }),
    row("Alan", { classYear: 2024, contactEmail: null }),
  ];

  it("passes everything with no filters", () => {
    expect(filterRosterRows(rows, NO_ROSTER_FILTERS)).toHaveLength(3);
  });

  it("filters by stage, class year and a name or email search together", () => {
    expect(ids(filterRosterRows(rows, { ...NO_ROSTER_FILTERS, stage: "invited" }))).toEqual(["Grace"]);
    expect(ids(filterRosterRows(rows, { ...NO_ROSTER_FILTERS, classYear: 2024 }))).toEqual(["Grace", "Alan"]);
    expect(ids(filterRosterRows(rows, { ...NO_ROSTER_FILTERS, query: " GRACE@" }))).toEqual(["Grace"]);
    expect(ids(filterRosterRows(rows, { stage: "invited", classYear: 2022, query: "" }))).toEqual([]);
  });

  it("lists class years newest first, once each", () => {
    expect(classYearOptions([...rows, row("Z", { classYear: null })])).toEqual([2024, 2022]);
  });
});

describe("sortRosterRows", () => {
  const rows = [
    row("Bea", { stage: "signedIn", lastActiveAt: "2026-11-20T00:00:00Z", inviteSentAt: "2026-11-01T00:00:00Z" }),
    row("Cy", { stage: "notInvited" }),
    row("Al", { stage: "onboarded", lastActiveAt: "2026-11-25T00:00:00Z", inviteSentAt: "2026-10-01T00:00:00Z", contactEmail: null }),
  ];

  it("sorts by name by default", () => {
    expect(ids(sortRosterRows(rows, DEFAULT_ROSTER_SORT))).toEqual(["Al", "Bea", "Cy"]);
  });

  it("sorts by stage in pipeline order", () => {
    expect(ids(sortRosterRows(rows, { key: "stage", dir: "asc" }))).toEqual(["Cy", "Bea", "Al"]);
  });

  it("sorts by last sign-in and invite date, keeping empty values last either way", () => {
    expect(ids(sortRosterRows(rows, { key: "lastSignIn", dir: "asc" }))).toEqual(["Bea", "Al", "Cy"]);
    expect(ids(sortRosterRows(rows, { key: "lastSignIn", dir: "desc" }))).toEqual(["Al", "Bea", "Cy"]);
    expect(ids(sortRosterRows(rows, { key: "invite", dir: "asc" }))).toEqual(["Al", "Bea", "Cy"]);
  });

  it("puts a missing contact address last", () => {
    expect(sortRosterRows(rows, { key: "contact", dir: "asc" }).at(-1)!.id).toBe("Al");
  });

  it("does not mutate its input", () => {
    const copy = [...rows];
    sortRosterRows(rows, { key: "stage", dir: "desc" });
    expect(rows).toEqual(copy);
  });

  it("toggles direction on the same column and starts ascending on a new one", () => {
    expect(nextRosterSort({ key: "name", dir: "asc" }, "name")).toEqual({ key: "name", dir: "desc" });
    expect(nextRosterSort({ key: "name", dir: "desc" }, "stage")).toEqual({ key: "stage", dir: "asc" });
  });
});

describe("selection", () => {
  it("splits a mixed selection into invite, new link and skipped rows", () => {
    const plan = planSelection([
      row("a", { stage: "notInvited" }),
      row("b", { stage: "linkExpired" }),
      row("c", { stage: "signedIn" }),
      row("d", { stage: "invited" }),
      row("e", { stage: "onboarded" }),
    ]);
    expect(plan).toEqual({ invite: ["a"], newLink: ["b", "c"], skipped: 2 });
  });

  it("copies each address once and leaves out missing ones", () => {
    expect(copyableEmails([row("a"), row("a2", { contactEmail: "a@example.edu" }), row("n", { contactEmail: null })])).toEqual([
      "a@example.edu",
    ]);
  });
});

describe("param parsing", () => {
  it("accepts known stages and plausible years only", () => {
    expect(parseRosterStage("invited")).toBe("invited");
    expect(parseRosterStage("nope")).toBeNull();
    expect(parseRosterStage(null)).toBeNull();
    expect(parseClassYear("2024")).toBe(2024);
    expect(parseClassYear("20x4")).toBeNull();
    expect(parseClassYear("")).toBeNull();
    expect(parseClassYear("12")).toBeNull();
  });
});
