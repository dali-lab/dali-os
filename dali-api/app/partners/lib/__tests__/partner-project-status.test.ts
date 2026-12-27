import { describe, it, expect, vi } from "vitest";
import { projectContextLine } from "../partner-project-status";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const term = { code: "26F", startMs: Date.UTC(2026, 8, 21), endMs: Date.UTC(2026, 11, 4) };
const now = new Date("2026-10-14T16:00:00Z");

describe("projectContextLine", () => {
  it("joins term week and next milestone for a live project", () => {
    const line = projectContextLine({
      kind: "live",
      now,
      term,
      fallbackTermCode: "26F",
      milestones: [{ title: "Midterm demo", startsOn: Date.UTC(2026, 9, 26), endsOn: Date.UTC(2026, 9, 30) }],
    });
    expect(line).toMatch(/^Fall 2026 · Week \d+ of \d+ · Next: Midterm demo on Oct 26$/);
  });
  it("leaves the milestone out when none is ahead", () => {
    const line = projectContextLine({
      kind: "live",
      now,
      term,
      fallbackTermCode: "26F",
      milestones: [{ title: "Old", startsOn: Date.UTC(2026, 8, 1), endsOn: Date.UTC(2026, 8, 5) }],
    });
    expect(line).not.toContain("Next:");
  });
  it("names the upcoming term between terms", () => {
    expect(projectContextLine({ kind: "live", now, term: null, fallbackTermCode: "27W", milestones: [] })).toBe("Winter 2027");
  });
  it("is null with no term data", () => {
    expect(projectContextLine({ kind: "live", now, term: null, fallbackTermCode: null, milestones: [] })).toBeNull();
  });
  it("spans terms and gives the wrap-up date for an ended project", () => {
    expect(projectContextLine({ kind: "ended", termCodes: ["26W", "26S"], endedAt: new Date("2026-06-10T12:00:00Z") })).toBe(
      "Winter 2026 to Spring 2026 · Wrapped up Jun 10",
    );
  });
  it("names a single term once", () => {
    expect(projectContextLine({ kind: "ended", termCodes: ["26S"], endedAt: new Date("2026-06-10T12:00:00Z") })).toBe(
      "Spring 2026 · Wrapped up Jun 10",
    );
  });
});
