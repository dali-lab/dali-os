import { describe, expect, it } from "vitest";
import { DAY_MS } from "~/lib/lab-weeks.shared";
import {
  boardSprints,
  currentSprint,
  defaultDeadline,
  snapToSprintStart,
  sprintContaining,
  type TermSprints,
} from "~/lib/board-sprints.shared";

const d = (y: number, m: number, day: number) => Date.UTC(y, m - 1, day);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const fmt = (s: { number: number; startsOn: number; endsOn: number; dueDefault: number }) =>
  [s.number, iso(s.startsOn), iso(s.endsOn), iso(s.dueDefault)] as const;

const fall = { startMs: d(2026, 9, 14), endMs: d(2026, 11, 25) };
const winter = { startMs: d(2027, 1, 5), endMs: d(2027, 3, 16) };

describe("boardSprints", () => {
  it("Monday boards match the lab weeks and are due on Sunday", () => {
    const sprints = boardSprints(fall, { anchor: "Monday" });
    expect(sprints).toHaveLength(10);
    expect(fmt(sprints[0]!)).toEqual([1, "2026-09-14", "2026-09-20", "2026-09-20"]);
    expect(fmt(sprints[9]!)).toEqual([10, "2026-11-16", "2026-11-25", "2026-11-25"]);
  });

  it("numbers the stub before the first Monday as sprint 1", () => {
    const sprints = boardSprints(winter, { anchor: "Monday" });
    expect(fmt(sprints[0]!)).toEqual([1, "2027-01-05", "2027-01-10", "2027-01-10"]);
    expect(fmt(sprints[1]!)).toEqual([2, "2027-01-11", "2027-01-17", "2027-01-17"]);
    expect(sprints.map((s) => s.number)).toEqual(sprints.map((_, i) => i + 1));
    expect(fmt(sprints[sprints.length - 1]!)).toEqual([10, "2027-03-08", "2027-03-16", "2027-03-16"]);
  });

  it("folds a short final stub even when the term opens with a stub", () => {
    const sprints = boardSprints({ startMs: d(2027, 1, 5), endMs: d(2027, 1, 19) }, { anchor: "Monday" });
    expect(sprints.map(fmt)).toEqual([
      [1, "2027-01-05", "2027-01-10", "2027-01-10"],
      [2, "2027-01-11", "2027-01-19", "2027-01-19"],
    ]);
  });

  it("weekday boards start on that weekday and are due the day before it", () => {
    const sprints = boardSprints(fall, { anchor: "Weekday", weekday: 3 });
    expect(fmt(sprints[0]!)).toEqual([1, "2026-09-14", "2026-09-15", "2026-09-15"]);
    expect(fmt(sprints[1]!)).toEqual([2, "2026-09-16", "2026-09-22", "2026-09-22"]);
    expect(new Date(sprints[2]!.startsOn).getUTCDay()).toBe(3);
  });

  it("falls back to Monday for an invalid weekday", () => {
    expect(boardSprints(fall, { anchor: "Weekday", weekday: 9 })).toEqual(boardSprints(fall, { anchor: "Monday" }));
  });

  it("meeting boards run from the day after one meeting to the next and are due on the meeting day", () => {
    const meetings = [d(2026, 9, 16), d(2026, 9, 23), d(2026, 10, 7)];
    const sprints = boardSprints(fall, { anchor: "Meeting", meetingDates: meetings });
    expect(sprints.slice(0, 3).map(fmt)).toEqual([
      [1, "2026-09-14", "2026-09-16", "2026-09-16"],
      [2, "2026-09-17", "2026-09-23", "2026-09-23"],
      [3, "2026-09-24", "2026-10-07", "2026-10-07"],
    ]);
  });

  it("a cancelled meeting makes a longer sprint", () => {
    const withAll = boardSprints(fall, { anchor: "Meeting", meetingDates: [d(2026, 9, 16), d(2026, 9, 23), d(2026, 9, 30)] });
    const withoutMiddle = boardSprints(fall, { anchor: "Meeting", meetingDates: [d(2026, 9, 16), d(2026, 9, 30)] });
    expect(withAll).toHaveLength(withoutMiddle.length + 1);
    expect(fmt(withoutMiddle[1]!)).toEqual([2, "2026-09-17", "2026-09-30", "2026-09-30"]);
  });

  it("a biweekly meeting makes two-week sprints", () => {
    const sprints = boardSprints(fall, { anchor: "Meeting", meetingDates: [d(2026, 9, 16), d(2026, 9, 30), d(2026, 10, 14)] });
    expect((sprints[1]!.endsOn - sprints[1]!.startsOn) / DAY_MS + 1).toBe(14);
  });

  it("keeps the last meeting day as the deadline when a short tail folds in", () => {
    const sprints = boardSprints(fall, { anchor: "Meeting", meetingDates: [d(2026, 11, 20)] });
    expect(sprints.map(fmt)).toEqual([[1, "2026-09-14", "2026-11-25", "2026-11-20"]]);
  });

  it("ignores meetings outside the term and dedupes same-day entries", () => {
    const sprints = boardSprints(fall, { anchor: "Meeting", meetingDates: [d(2026, 9, 1), d(2026, 9, 16), d(2026, 9, 16) + 3600_000] });
    expect(sprints[0]!.endsOn).toBe(d(2026, 9, 16));
  });

  it("falls back to Monday sprints when no meeting lands in the term", () => {
    expect(boardSprints(fall, { anchor: "Meeting", meetingDates: [] })).toEqual(boardSprints(fall, { anchor: "Monday" }));
    expect(boardSprints(fall, { anchor: "Meeting", meetingDates: [d(2025, 1, 1)] })).toEqual(boardSprints(fall, { anchor: "Monday" }));
  });

  it("None has no sprints", () => {
    expect(boardSprints(fall, { anchor: "None" })).toEqual([]);
  });

  it("covers the term with no gaps", () => {
    for (const config of [
      { anchor: "Monday" as const },
      { anchor: "Weekday" as const, weekday: 5 },
      { anchor: "Meeting" as const, meetingDates: [d(2026, 9, 16), d(2026, 10, 14), d(2026, 10, 21)] },
    ]) {
      const sprints = boardSprints(fall, config);
      expect(sprints[0]!.startsOn).toBe(fall.startMs);
      expect(sprints[sprints.length - 1]!.endsOn).toBe(fall.endMs);
      sprints.slice(1).forEach((s, i) => expect(s.startsOn).toBe(sprints[i]!.endsOn + DAY_MS));
    }
  });
});

describe("sprintContaining, snapToSprintStart, defaultDeadline", () => {
  const sprints = boardSprints(fall, { anchor: "Monday" });

  it("finds the sprint holding a date, ignoring the time of day", () => {
    expect(sprintContaining(d(2026, 9, 23) + 5 * 3600_000, sprints)?.number).toBe(2);
    expect(sprintContaining(d(2026, 12, 1), sprints)).toBeNull();
  });

  it("snaps a date to its sprint start, clamping outside the term", () => {
    expect(iso(snapToSprintStart(d(2026, 9, 23), sprints)!)).toBe("2026-09-21");
    expect(iso(snapToSprintStart(d(2026, 8, 1), sprints)!)).toBe("2026-09-14");
    expect(iso(snapToSprintStart(d(2027, 1, 1), sprints)!)).toBe("2026-11-16");
    expect(snapToSprintStart(d(2026, 9, 23), [])).toBeNull();
  });

  it("uses the sprint's due default as the deadline", () => {
    expect(iso(defaultDeadline(sprints[1]!))).toBe("2026-09-27");
  });
});

describe("currentSprint", () => {
  const term = (id: string, span: { startMs: number; endMs: number }, runs: boolean): TermSprints => ({
    id,
    ...span,
    runs,
    sprints: boardSprints(span, { anchor: "Monday" }),
  });
  const terms = [term("f", fall, true), term("w", winter, true)];

  it("is the sprint holding today inside a term", () => {
    expect(currentSprint(d(2026, 9, 23), terms)).toMatchObject({ termId: "f", sprint: { number: 2 } });
  });

  it("between terms is the next term's first sprint, even a short one, when the project runs it", () => {
    expect(currentSprint(d(2026, 12, 15), terms)).toMatchObject({ termId: "w", sprint: { number: 1, startsOn: d(2027, 1, 5) } });
  });

  it("between terms is the last sprint when the project does not run the next term", () => {
    const skip = [term("f", fall, true), term("w", winter, false)];
    expect(currentSprint(d(2026, 12, 15), skip)).toMatchObject({ termId: "f", sprint: { number: 10 } });
  });

  it("inside a term the project does not run there is no current sprint", () => {
    expect(currentSprint(d(2027, 2, 1), [term("f", fall, true), term("w", winter, false)])).toBeNull();
  });

  it("is null before any run term has happened", () => {
    expect(currentSprint(d(2026, 6, 1), [term("f", fall, false)])).toBeNull();
  });
});
