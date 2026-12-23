import { describe, expect, it } from "vitest";
import { PROMPT_DELAY_MS, needsMarking, promptAskAt } from "~/calendar/lib/attendance-prompt";

describe("promptAskAt", () => {
  const start = new Date("2026-12-18T20:00:00Z");

  it("asks the organizer at +5:00, a project mentor at +5:20 and any other marker at +5:40", () => {
    expect(promptAskAt(start, "organizer").toISOString()).toBe("2026-12-18T20:05:00.000Z");
    expect(promptAskAt(start, "mentor").toISOString()).toBe("2026-12-18T20:05:20.000Z");
    expect(promptAskAt(start, "marker").toISOString()).toBe("2026-12-18T20:05:40.000Z");
  });

  it("orders the ranks strictly", () => {
    expect(PROMPT_DELAY_MS.organizer).toBeLessThan(PROMPT_DELAY_MS.mentor);
    expect(PROMPT_DELAY_MS.mentor).toBeLessThan(PROMPT_DELAY_MS.marker);
  });
});

describe("needsMarking", () => {
  it("is true only while a required person has no status and no pending request", () => {
    expect(needsMarking([{ userId: "a", status: null, optional: false }])).toBe(true);
    expect(needsMarking([{ userId: "a", status: null, optional: true }])).toBe(false);
    expect(needsMarking([{ userId: "a", status: "Absent", optional: false }])).toBe(false);
    expect(needsMarking([{ userId: "a", status: null, optional: false }], ["a"])).toBe(false);
  });
});
