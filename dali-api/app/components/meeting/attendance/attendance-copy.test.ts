process.env.TZ = "America/Los_Angeles";

import { describe, expect, it } from "vitest";
import {
  summaryLine,
  arrivalIso,
  clockValue,
  conflictMessage,
  deadlineLine,
  hoverCard,
  inlineNote,
  lockedLine,
  recordedLine,
  shortName,
  statusWord,
  turnOffSelfCheckInLine,
} from "./attendance-copy";
import type { PanelChange, PanelRow } from "./types";

const START = "2026-12-17T20:00:00.000Z"; // 3:00 PM ET

function row(over: Partial<PanelRow> = {}): PanelRow {
  return {
    userId: "u1",
    name: "Maya Chen",
    photoUrl: null,
    optional: false,
    status: "Here",
    late: false,
    reason: null,
    source: "Marker",
    markedByUserId: "o1",
    markedByName: "Riley Park",
    markedAfterMeeting: false,
    checkedInAt: null,
    arrivedAt: null,
    markedAt: null,
    lastChange: null,
    before: null,
    ...over,
  };
}

function change(over: Partial<PanelChange> = {}): PanelChange {
  return {
    fromStatus: "Absent",
    toStatus: "Here",
    fromLate: false,
    toLate: false,
    actorName: "Riley Park",
    reason: "Messaged me Friday.",
    source: "Marker",
    at: "2026-12-18T15:12:00.000Z",
    ...over,
  };
}

describe("statusWord", () => {
  it("names every status, Late on Here, and unmarked", () => {
    expect(statusWord("Here")).toBe("Here");
    expect(statusWord("Here", true)).toBe("Here, late");
    expect(statusWord("Absent", true)).toBe("Absent");
    expect(statusWord("Excused")).toBe("Excused");
    expect(statusWord(null)).toBe("Not marked");
  });
});

describe("recordedLine", () => {
  it("says how each source recorded the row", () => {
    expect(recordedLine("SelfCheckIn", "Here", null)).toBe("Checked in");
    expect(recordedLine("Scan", "Here", null)).toBe("Pass scanned");
    expect(recordedLine("Marker", "Absent", "Riley Park")).toBe("Marked by Riley Park");
    expect(recordedLine("System", "Absent", null)).toBe("Marked absent when check-in closed");
    expect(recordedLine(null, null, null)).toBeNull();
  });
});

describe("hoverCard", () => {
  it("gives a self check-in its time and minutes after the start when times are visible", () => {
    const card = hoverCard(row({ source: "SelfCheckIn", late: true, checkedInAt: "2026-12-17T20:19:00.000Z", arrivedAt: "2026-12-17T20:19:00.000Z" }), START);
    expect(card.title).toBe("Here, late · arrived 3:19 PM");
    expect(card.lines).toEqual(["Checked in 3:19 PM, 19 min after the start"]);
  });

  it("drops every time when the server stripped them", () => {
    const card = hoverCard(row({ source: "SelfCheckIn", late: true }), START);
    expect(card.title).toBe("Here, late");
    expect(card.lines).toEqual(["Checked in"]);
    expect(card.lines.join(" ")).not.toMatch(/\d:\d\d/);
  });

  it("shows the last change with who, when and reason, and what came before", () => {
    const card = hoverCard(
      row({
        markedAfterMeeting: true,
        lastChange: change(),
        before: change({ fromStatus: null, toStatus: "Absent", source: "System", actorName: null, reason: null, at: "2026-12-18T01:45:00.000Z" }),
      }),
      START,
    );
    expect(card.title).toBe("Here, on time · marked after the meeting");
    expect(card.lines).toEqual([
      "Marked by Riley Park",
      "Changed from Absent by Riley Park, Dec 18, 10:12 AM",
      "Reason: Messaged me Friday.",
    ]);
    expect(card.footnote).toBe("Before: marked absent when check-in closed, Dec 17, 8:45 PM. No check-in or pass scan.");
  });

  it("keeps the reason for an absence and leaves a first mark out of the change lines", () => {
    const card = hoverCard(
      row({ status: "Excused", reason: "At a conference", lastChange: change({ fromStatus: null, toStatus: "Excused" }) }),
      START,
    );
    expect(card.title).toBe("Excused");
    expect(card.lines).toEqual(["Marked by Riley Park", "Reason: At a conference"]);
    expect(card.footnote).toBeNull();
  });
});

describe("hoverCard history", () => {
  it("drops Before when it only repeats the change line", () => {
    const card = hoverCard(
      row({
        late: true,
        lastChange: change({ toLate: true, reason: "Came in after class" }),
        before: change({ fromStatus: null, toStatus: "Absent", reason: null, at: "2026-12-18T15:10:00.000Z" }),
      }),
      START,
    );
    expect(card.lines).toContain("Changed from Absent by Riley Park, Dec 18, 10:12 AM");
    expect(card.footnote).toBeNull();
  });

  it("keeps Before when someone else marked it first", () => {
    const card = hoverCard(
      row({ lastChange: change(), before: change({ fromStatus: null, toStatus: "Absent", actorName: "Sam Ortiz" }) }),
      START,
    );
    expect(card.footnote).toBe("Before: marked absent by Sam Ortiz, Dec 18, 10:12 AM.");
  });

  it("gives a marker-set row its marked time when the server sent it, such as the viewer's own row", () => {
    const card = hoverCard(row({ markedAt: "2026-12-17T20:02:00.000Z" }), START);
    expect(card.lines).toEqual(["Marked by Riley Park, Dec 17, 3:02 PM"]);
  });
});

describe("inlineNote", () => {
  it("tells an attendee their own check-in time", () => {
    expect(inlineNote(row({ source: "SelfCheckIn", checkedInAt: "2026-12-17T20:19:00.000Z" }), "u1")).toBe("You checked in at 3:19 PM");
  });

  it("names who marked a row after the meeting", () => {
    expect(inlineNote(row({ markedAfterMeeting: true }), "viewer")).toBe("Riley P. marked this after the meeting");
    expect(inlineNote(row(), "viewer")).toBeNull();
  });
});

describe("lines for the change window and conflicts", () => {
  it("phrases the deadline, the lock and a conflict", () => {
    expect(deadlineLine("2026-12-25T01:30:00.000Z")).toBe("You can change this until Dec 24, 8:30 PM.");
    expect(lockedLine("2026-12-25T01:30:00.000Z")).toBe("Changes closed Dec 24. Core can still change this.");
    expect(conflictMessage("Ava Brooks", "Here", false, "Ada Lin")).toBe("Ava Brooks was just marked Here by Ada Lin.");
    expect(conflictMessage("Ava Brooks", null, false, null)).toBe("Ava Brooks was just marked not marked.");
  });

  it("shortens names to first name and last initial", () => {
    expect(shortName("Maya Chen")).toBe("Maya C.");
    expect(shortName("Cher")).toBe("Cher");
  });
});

describe("arrival times", () => {
  it("round-trips a picked clock time on the sitting's day", () => {
    const iso = arrivalIso(START, "15:20")!;
    expect(clockValue(iso)).toBe("15:20");
    expect(new Date(iso).getTime() - new Date(START).getTime()).toBeLessThan(24 * 3_600_000);
    expect(arrivalIso(START, "nope")).toBeNull();
  });

  it("reads and writes Eastern time on a device in another zone", () => {
    expect(clockValue(START)).toBe("15:00");
    expect(arrivalIso(START, "15:20")).toBe("2026-12-17T20:20:00.000Z");
    expect(arrivalIso("2026-12-18T01:00:00.000Z", "20:15")).toBe("2026-12-18T01:15:00.000Z");
    expect(arrivalIso("2026-11-01T19:00:00.000Z", "14:10")).toBe("2026-11-01T19:10:00.000Z");
    expect(arrivalIso("2026-03-08T18:00:00.000Z", "14:10")).toBe("2026-03-08T18:10:00.000Z");
  });
});

describe("turnOffSelfCheckInLine", () => {
  it("says nobody has checked in instead of counting 0 people", () => {
    expect(turnOffSelfCheckInLine(0)).toContain("Nobody has checked in yet.");
    expect(turnOffSelfCheckInLine(0)).not.toContain("0 people");
  });

  it("uses the singular for one person and the plural otherwise", () => {
    expect(turnOffSelfCheckInLine(1)).toContain("The 1 person who already checked in stays checked in.");
    expect(turnOffSelfCheckInLine(3)).toContain("The 3 people who already checked in stay checked in.");
  });
});

describe("summaryLine", () => {
  it("joins the nonzero counts on one line", () => {
    expect(
      summaryLine([
        [1, "excused"],
        [4, "absent"],
        [0, "not marked"],
        [2, "late"],
      ]),
    ).toBe("1 excused · 4 absent · 2 late");
    expect(summaryLine([[0, "late"]])).toBe("");
  });
});
