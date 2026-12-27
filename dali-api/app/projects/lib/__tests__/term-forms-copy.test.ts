import { termSeason, termCodeLabel } from "~/lib/display";
import { describe, expect, it, vi } from "vitest";
import { changeFormWarning, lockMissingNote, lockPillLabel, undoOpeningDescription, combineEastern, dayBefore, formsSummary, nameList, pageSubtitle, pickerCount, rowActions, rowChip, rowDetail, rowProgress, splitEastern, termFormHref, toast, TERM_SLOT_CONFIG, type CopyRow } from "../term-forms-copy";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const row = (over: Partial<CopyRow> = {}): CopyRow => ({
  slot: "intent-to-work",
  term: { id: "t27w", code: "27W" },
  termStarted: false,
  state: "not-open",
  stillOpen: false,
  binding: null,
  counts: null,
  ...over,
});
const binding = (over: Partial<NonNullable<CopyRow["binding"]>> = {}) => ({
  opensAt: null,
  closesAt: null,
  openedAt: null,
  closedAt: null,
  ...over,
});
const counts = (over: Partial<NonNullable<CopyRow["counts"]>> = {}) => ({
  responded: 58,
  expected: 61,
  levelUp: null,
  ...over,
});

describe("term names", () => {
  it("spells a term code out", () => {
    expect(termCodeLabel("27W")).toBe("Winter 2027");
    expect(termCodeLabel("26F")).toBe("Fall 2026");
    expect(termCodeLabel("26X")).toBe("Summer 2026");
    expect(termCodeLabel("odd")).toBe("odd");
    expect(termSeason("27S")).toBe("spring");
  });
});

describe("rowDetail", () => {
  it("says the next term isn't set up when there is none", () => {
    expect(rowDetail(row({ term: null }))).toBe("Next term isn't set up yet");
  });

  it("closed shows its close date, or just Closed for older terms", () => {
    const closed = row({ state: "closed", binding: binding({ closedAt: "2026-11-14T12:00:00Z" }) });
    expect(rowDetail(closed)).toBe("For Winter 2027 · Closed Nov 14");
    expect(rowDetail(row({ state: "closed", binding: binding() }))).toBe("For Winter 2027 · Closed");
  });

  it("open shows the close date or says there is none", () => {
    const until = row({ state: "open", binding: binding({ closesAt: "2026-11-21T12:00:00Z" }) });
    expect(rowDetail(until)).toBe("For Winter 2027 · Open until Nov 21");
    expect(rowDetail(row({ state: "open", binding: binding() }))).toBe("For Winter 2027 · Open, no close date");
  });

  it("a still-open form reads Still open", () => {
    expect(rowDetail(row({ state: "open", stillOpen: true, termStarted: true, binding: binding() }))).toBe(
      "For Winter 2027 · Still open, no close date",
    );
  });

  it("scheduled shows when it opens", () => {
    const scheduled = row({ state: "scheduled", binding: binding({ opensAt: "2026-11-26T12:00:00Z" }) });
    expect(rowDetail(scheduled)).toBe("For Winter 2027 · Opens Nov 26");
  });

  it("not open reuses the earlier season's form when one exists", () => {
    expect(rowDetail(row({ term: { id: "t27s", code: "27S" } }), { reusesFrom: "winter" })).toBe(
      "For Spring 2027 · Reuses the winter form",
    );
    expect(rowDetail(row({ term: { id: "t27s", code: "27S" } }))).toBe("For Spring 2027");
  });
});

describe("rowChip and rowProgress", () => {
  it("names each state", () => {
    expect(rowChip(row({ state: "closed" }))).toEqual({ label: "Closed", tone: "unset" });
    expect(rowChip(row({ state: "open" }))).toEqual({ label: "Open", tone: "done" });
    expect(rowChip(row({ state: "scheduled" })).label).toBe("Scheduled");
    expect(rowChip(row()).label).toBe("Not open");
  });

  it("counts responses against who was expected", () => {
    expect(rowProgress(row({ state: "closed", binding: binding(), counts: counts() }))).toEqual({
      text: "58 of 61 responded",
      pct: 95,
    });
  });

  it("never shows more responses than expected as a fraction", () => {
    expect(rowProgress(row({ state: "open", binding: binding(), counts: counts({ responded: 13, expected: 9 }) }))).toEqual({
      text: "13 responded · 9 expected",
      pct: 100,
    });
  });

  it("drops the total when it can't be known", () => {
    expect(rowProgress(row({ state: "closed", binding: binding(), counts: counts({ expected: null }) }))).toEqual({
      text: "58 responded",
      pct: null,
    });
  });

  it("counts level up by decided requests", () => {
    const levelUp = row({
      slot: "level-up",
      state: "open",
      binding: binding(),
      counts: counts({ responded: 12, expected: null, levelUp: { decided: 8, pending: 4, unmapped: 0 } }),
    });
    expect(rowProgress(levelUp)).toEqual({ text: "8 of 12 decided", pct: 67 });
  });

  it("says not open yet with no binding", () => {
    expect(rowProgress(row())).toEqual({ text: "Not open yet", pct: null });
  });
});

describe("rowActions", () => {
  const closed = row({ state: "closed", binding: binding(), counts: counts() });
  const levelUpOpen = row({ slot: "level-up", state: "open", binding: binding(), counts: counts() });
  const bids = row({ slot: "project-bids" });

  it("gives the first not-open form the primary button", () => {
    const actions = rowActions([row(), levelUpOpen, bids]);
    expect(actions[0]).toEqual({ kind: "open", label: "Open for winter", primary: true });
    expect(actions[2]).toEqual({ kind: "open", label: "Open for winter", primary: false });
  });

  it("holds the primary button back while an earlier form is still collecting", () => {
    const actions = rowActions([closed, levelUpOpen, bids]);
    expect(actions[2]).toMatchObject({ kind: "open", primary: false });
  });

  it("offers Close on a still-open form and the count noun on the rest", () => {
    const still = row({ slot: "level-up", state: "open", stillOpen: true, binding: binding() });
    const actions = rowActions([closed, still, bids]);
    expect(actions[0]).toEqual({ kind: "link", label: "Responses", primary: false });
    expect(actions[1]).toEqual({ kind: "close", label: "Close", primary: false });
    expect(rowActions([levelUpOpen])[0]).toEqual({ kind: "link", label: "Requests", primary: false });
  });

  it("offers nothing when the next term isn't set up", () => {
    expect(rowActions([row({ term: null })])).toEqual([null]);
  });
});

describe("formsSummary", () => {
  it("counts open forms, else closed ones", () => {
    expect(formsSummary([row({ state: "open" }), row(), row()])).toBe("1 open");
    expect(formsSummary([row({ state: "closed" }), row(), row()])).toBe("1 of 3 closed");
  });
});

describe("pageSubtitle", () => {
  it("joins the form name with its dates", () => {
    const closed = row({ state: "closed", binding: binding({ openedAt: "2026-11-01T12:00:00Z", closedAt: "2026-11-14T12:00:00Z" }) });
    expect(pageSubtitle(closed, "Winter intent form")).toBe("Winter intent form · Opened Nov 1, closed Nov 14");
    const open = row({ state: "open", binding: binding({ openedAt: "2026-11-01T12:00:00Z" }) });
    expect(pageSubtitle(open, "Winter intent form")).toBe("Winter intent form · Opened Nov 1, no close date");
  });

  it("is empty without a form", () => {
    expect(pageSubtitle(row(), null)).toBe("");
  });
});

describe("slot config", () => {
  it("level up has no Missing tab; intent and bids do", () => {
    expect(TERM_SLOT_CONFIG["level-up"].hasMissing).toBe(false);
    expect(TERM_SLOT_CONFIG["intent-to-work"].hasMissing).toBe(true);
    expect(TERM_SLOT_CONFIG["project-bids"].hasMissing).toBe(true);
  });
});

describe("links", () => {
  it("builds the form page link with its term", () => {
    expect(termFormHref("level-up", "t1")).toBe("/core/term-forms/level-up?term=t1");
    expect(termFormHref("level-up", "t1", { action: "open" })).toBe("/core/term-forms/level-up?term=t1&action=open");
    expect(termFormHref("project-bids")).toBe("/core/term-forms/project-bids");
  });
});

describe("toasts and lists", () => {
  it("words the toasts", () => {
    expect(toast.open("Intent to work", "2026-11-21T12:00:00Z", null)).toBe("Intent to work is open until Sat, Nov 21.");
    expect(toast.open("Intent to work", null, null)).toBe("Intent to work is open.");
    expect(toast.open("Intent to work", null, "2026-11-26T12:00:00Z")).toBe("Intent to work opens Thu, Nov 26.");
    expect(toast.closed("Intent to work")).toBe("Intent to work is closed.");
    expect(toast.reminded(3)).toBe("Reminder sent to 3 people.");
    expect(toast.reminded(1)).toBe("Reminder sent to 1 person.");
  });

  it("lists names, three then the rest", () => {
    expect(nameList(["Ada"])).toBe("Ada");
    expect(nameList(["Ada", "Alan", "Mary"])).toBe("Ada, Alan and Mary");
    expect(nameList(["Ada", "Alan", "Mary", "Grace"])).toBe("Ada, Alan, Mary and 1 other");
    expect(nameList(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 others");
  });

  it("shows picker counts", () => {
    expect(pickerCount({ responded: 58, expected: 61, levelUp: null })).toBe("58 of 61");
    expect(pickerCount({ responded: 22, expected: null, levelUp: null })).toBe("22");
    expect(pickerCount({ responded: 1, expected: null, levelUp: { decided: 0 } })).toBe("1 request");
  });
});

describe("dates", () => {
  it("round-trips a local date and time", () => {
    const iso = combineEastern("2026-11-21", "23:59")!;
    expect(splitEastern(iso, "09:00")).toEqual({ date: "2026-11-21", time: "23:59" });
    expect(combineEastern("", "23:59")).toBeNull();
    expect(splitEastern(null, "09:00")).toEqual({ date: "", time: "09:00" });
  });

  it.each(["America/Los_Angeles", "Asia/Tokyo"])("means Eastern time on a device in %s, in the fields and the text", (zone) => {
    const device = process.env.TZ;
    process.env.TZ = zone;
    try {
      const iso = combineEastern("2027-01-12", "23:59")!;
      expect(iso).toBe("2027-01-13T04:59:00.000Z");
      expect(splitEastern(iso, "09:00")).toEqual({ date: "2027-01-12", time: "23:59" });
      expect(toast.open("Bids", iso, null)).toBe("Bids is open until Tue, Jan 12.");
      const open = row({ state: "open", binding: { opensAt: null, closesAt: iso, openedAt: null, closedAt: null } });
      expect(rowDetail(open)).toContain("Open until Jan 12");
      expect(pageSubtitle(open, "Bids")).toContain("loses Jan 12");
    } finally {
      process.env.TZ = device;
    }
  });

  it("finds the day before", () => {
    expect(dayBefore("2026-11-21T12:00:00.000Z")).toBe("2026-11-20T12:00:00.000Z");
  });
});

describe("settings copy", () => {
  it("warns how many answers stay with the old form", () => {
    expect(changeFormWarning(58, "Winter intent form")).toBe(
      "58 members already responded. Their answers stay under Winter intent form's questions. Members who haven't responded get the new form.",
    );
    expect(changeFormWarning(1, "Form")).toMatch(/^1 member already responded\./);
  });

  it("counts who is still missing for the lock, and says nothing when nobody is or it's unknown", () => {
    expect(lockMissingNote(3)).toBe("3 members haven't responded yet.");
    expect(lockMissingNote(1)).toBe("1 member hasn't responded yet.");
    expect(lockMissingNote(0)).toBeNull();
    expect(lockMissingNote(null)).toBeNull();
  });

  it("names the locked audience on the pill", () => {
    expect(lockPillLabel("Group")).toBe("Required for everyone active");
    expect(lockPillLabel("Mentors")).toBe("Required for mentors");
    expect(lockPillLabel(null)).toBeNull();
    expect(lockPillLabel("Unknown")).toBeNull();
  });

  it("explains what undoing an opening does", () => {
    expect(undoOpeningDescription("Winter intent form")).toBe(
      "Nobody has responded yet. Winter intent form goes back to not open and leaves members' Paperwork. You can open it again later.",
    );
  });
});
