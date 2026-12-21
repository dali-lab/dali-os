import { describe, expect, it } from "vitest";
import { boardSprints } from "~/lib/board-sprints.shared";
import { flattenSprints, snapSpanToSprints, sprintAround, sprintSpanLabel } from "../sprints";

const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);

const fall = { id: "f", code: "25F", startMs: day(2025, 9, 11), endMs: day(2025, 11, 18), runs: true };
const winter = { id: "w", code: "26W", startMs: day(2026, 1, 5), endMs: day(2026, 3, 10), runs: true };

function sprintsFor(config: Parameters<typeof boardSprints>[1]) {
  return flattenSprints(
    [fall, winter].map((t) => ({ ...t, sprints: boardSprints(t, config) })),
  );
}

describe("sprintSpanLabel", () => {
  const monday = sprintsFor({ anchor: "Monday" });

  it("numbers a Thursday-start term from its first short sprint, like the board", () => {
    expect(new Date(fall.startMs).getUTCDay()).toBe(4);
    expect(sprintSpanLabel(day(2025, 9, 11), day(2025, 9, 14), monday)).toBe("Sprint 1");
    expect(sprintSpanLabel(day(2025, 9, 15), day(2025, 9, 21), monday)).toBe("Sprint 2");
    expect(sprintSpanLabel(day(2025, 9, 11), day(2025, 10, 5), monday)).toBe("Sprints 1 – 4");
  });

  it("follows a weekday anchor", () => {
    const thursday = sprintsFor({ anchor: "Weekday", weekday: 4 });
    expect(sprintSpanLabel(day(2025, 9, 11), day(2025, 9, 17), thursday)).toBe("Sprint 1");
    expect(sprintSpanLabel(day(2025, 9, 18), day(2025, 10, 1), thursday)).toBe("Sprints 2 – 3");
  });

  it("adds term codes when the span crosses terms", () => {
    expect(sprintSpanLabel(day(2025, 11, 10), day(2026, 1, 12), monday)).toBe("Sprints 25F 10 – 26W 2");
  });

  it("snaps edges in a term break to the nearest sprint inside the span", () => {
    expect(sprintSpanLabel(day(2025, 12, 20), day(2026, 1, 7), monday)).toBe("Sprint 1");
    expect(sprintSpanLabel(day(2025, 11, 17), day(2025, 12, 25), monday)).toBe("Sprint 10");
  });

  it("says Not scheduled without dates and labels one date on its own", () => {
    expect(sprintSpanLabel(null, null, monday)).toBe("Not scheduled");
    expect(sprintSpanLabel(null, day(2025, 9, 16), monday)).toBe("Sprint 2");
    expect(sprintSpanLabel(day(2025, 9, 16), null, monday)).toBe("Sprint 2");
  });

  it("falls back to dates when no sprint covers the span", () => {
    expect(sprintSpanLabel(day(2025, 12, 20), day(2025, 12, 30), monday)).toBe("Dec 20 – Dec 30");
    expect(sprintSpanLabel(day(2025, 9, 16), day(2025, 9, 16), [])).toBe("Sep 16");
  });
});

describe("snapSpanToSprints", () => {
  const monday = sprintsFor({ anchor: "Monday" });

  it("snaps a picked day to its sprint's bounds", () => {
    expect(sprintAround(day(2025, 9, 12), monday)).toEqual({ startMs: day(2025, 9, 11), endMs: day(2025, 9, 14) });
    expect(snapSpanToSprints("start", day(2025, 9, 17), null, monday)).toEqual({
      startMs: day(2025, 9, 15),
      endMs: day(2025, 9, 21),
    });
  });

  it("keeps the other edge when it still fits and resets it when it does not", () => {
    const current = { startMs: day(2025, 9, 15), endMs: day(2025, 10, 5) };
    expect(snapSpanToSprints("end", day(2025, 10, 15), current, monday)).toEqual({
      startMs: day(2025, 9, 15),
      endMs: day(2025, 10, 19),
    });
    expect(snapSpanToSprints("start", day(2025, 10, 15), current, monday)).toEqual({
      startMs: day(2025, 10, 13),
      endMs: day(2025, 10, 19),
    });
  });

  it("snaps to Monday weeks outside any sprint", () => {
    expect(sprintAround(day(2025, 12, 24), monday)).toEqual({ startMs: day(2025, 12, 22), endMs: day(2025, 12, 28) });
  });
});
