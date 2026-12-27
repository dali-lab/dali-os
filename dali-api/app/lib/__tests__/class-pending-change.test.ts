import { describe, expect, it } from "vitest";
import { computePendingChange, offeringFingerprint } from "~/lib/class-pending-change.server";
import { sessionsPeriodText, sessionsToMeetings, type OfferingSession } from "~/calendar/lib/offering";
import { expandClassOccurrences } from "~/calendar/lib/class-schedule";

const main: OfferingSession = {
  days: [1, 3, 5],
  startMin: 610,
  endMin: 675,
  isXHour: false,
  building: "Kemeny",
  room: "008",
  startDate: "2027-01-05T05:00:00Z",
  endDate: "2027-03-09T05:00:00Z",
};
const xhour: OfferingSession = { ...main, days: [4], startMin: 735, endMin: 785, isXHour: true, room: "009" };

const stored = (sessions: OfferingSession[], includeXHour = true) => sessionsToMeetings(sessions, includeXHour);
const cls = (sessions: OfferingSession[], over: Record<string, unknown> = {}) => ({
  meetings: stored(sessions),
  keptOfferingFingerprint: null as string | null,
  ...over,
});

describe("computePendingChange", () => {
  it("is empty when the class matches the section", () => {
    expect(computePendingChange(cls([main, xhour]), [main, xhour])).toEqual({ pendingChange: null, kept: false });
  });

  it("describes a room change", () => {
    const fresh = [{ ...main, room: "105" }, xhour];
    const { pendingChange } = computePendingChange(cls([main, xhour]), fresh);
    expect(pendingChange).toEqual({
      kinds: ["room"],
      summary: "Room is now Kemeny 105 and Kemeny 009 (was Kemeny 008 and Kemeny 009).",
      offeringFingerprint: offeringFingerprint(fresh),
    });
  });

  it("describes a time change across meridiems", () => {
    const fresh = [{ ...main, days: [2, 4], startMin: 685, endMin: 780 }];
    const { pendingChange } = computePendingChange(cls([main], {}), fresh);
    expect(pendingChange?.kinds).toEqual(["time"]);
    expect(pendingChange?.summary).toBe("Time is now Tue, Thu 11:25 am to 1:00 pm (was Mon, Wed, Fri 10:10 to 11:15 am).");
  });

  it("describes a date change", () => {
    const fresh = [{ ...main, endDate: "2027-02-23T05:00:00Z" }];
    const { pendingChange } = computePendingChange(cls([main]), fresh);
    expect(pendingChange).toMatchObject({ kinds: ["dates"], summary: "Dates are now Jan 5 to Feb 23 (was Jan 5 to Mar 9)." });
  });

  it("lists every kind that changed", () => {
    const fresh = [{ ...main, room: "1", startMin: 600 }];
    expect(computePendingChange(cls([main]), fresh).pendingChange?.kinds).toEqual(["time", "room"]);
  });

  it("is suppressed, and flagged kept, when the member kept this exact version", () => {
    const fresh = [{ ...main, room: "105" }];
    const result = computePendingChange(cls([main], { keptOfferingFingerprint: offeringFingerprint(fresh) }), fresh);
    expect(result).toEqual({ pendingChange: null, kept: true });
  });

  it("shows again when Dartmouth changes after the member kept a version", () => {
    const kept = [{ ...main, room: "105" }];
    const newer = [{ ...main, room: "200" }];
    const result = computePendingChange(cls([main], { keptOfferingFingerprint: offeringFingerprint(kept) }), newer);
    expect(result.kept).toBe(false);
    expect(result.pendingChange?.offeringFingerprint).toBe(offeringFingerprint(newer));
  });

  it("ignores the x-hour when the class did not include it", () => {
    const result = computePendingChange({ meetings: stored([main, xhour], false), keptOfferingFingerprint: null }, [main, xhour]);
    expect(result.pendingChange).toBeNull();
  });

  it("skips room and date checks for a class saved without them", () => {
    const legacy = [{ kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675 }];
    const fresh = [{ ...main, room: "105" }];
    expect(computePendingChange({ meetings: legacy, keptOfferingFingerprint: null }, fresh).pendingChange).toBeNull();
    const retimed = [{ ...main, startMin: 700 }];
    expect(computePendingChange({ meetings: legacy, keptOfferingFingerprint: null }, retimed).pendingChange?.kinds).toEqual(["time"]);
  });

  it("is empty with no timed sessions or no stored meetings", () => {
    expect(computePendingChange(cls([main]), []).pendingChange).toBeNull();
    expect(computePendingChange({ meetings: null, keptOfferingFingerprint: null }, [main]).pendingChange).toBeNull();
  });
});

describe("offeringFingerprint", () => {
  it("is stable and changes with any session field", () => {
    expect(offeringFingerprint([main])).toBe(offeringFingerprint([{ ...main }]));
    for (const change of [{ room: "9" }, { building: "X" }, { startMin: 1 }, { days: [2] }, { endDate: null }]) {
      expect(offeringFingerprint([{ ...main, ...change }])).not.toBe(offeringFingerprint([main]));
    }
  });
});

describe("offering helpers", () => {
  it("builds meetings with per-session rooms and dates, honoring the x-hour opt-in", () => {
    expect(sessionsToMeetings([main, xhour], true)).toEqual([
      { kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675, location: "Kemeny 008", startDate: main.startDate, endDate: main.endDate },
      { kind: "xhour", days: [4], startMin: 735, endMin: 785, location: "Kemeny 009", startDate: main.startDate, endDate: main.endDate },
    ]);
    expect(sessionsToMeetings([main, xhour], false)).toHaveLength(1);
  });

  it("builds a period text from sessions", () => {
    expect(sessionsPeriodText([main, xhour])).toBe("MWF 10:10-11:15, Th 12:15-1:05 (x-hour)");
    expect(sessionsPeriodText([])).toBeNull();
  });

  it("limits local occurrences to the meeting's own dates", () => {
    const meetings = sessionsToMeetings([{ ...main, days: [1], startDate: "2027-01-11T05:00:00Z", endDate: "2027-01-25T05:00:00Z" }], false);
    const out = expandClassOccurrences(
      meetings,
      new Date("2027-01-04T05:00:00Z"),
      new Date("2027-03-09T05:00:00Z"),
      new Date("2027-01-04T05:00:00Z"),
      new Date("2027-03-09T05:00:00Z"),
    );
    expect(out.map((o) => o.startIso.slice(0, 10))).toEqual(["2027-01-11", "2027-01-18", "2027-01-25"]);
  });
});
