import { describe, expect, it } from "vitest";
import { buildStreamRows, firstLine } from "~/calendar/lib/notes-stream";

const weekly = (selectedAt: string) => ({
  selectedAt: new Date(selectedAt),
  createdAt: new Date("2025-12-01T00:00:00Z"),
  durationMinutes: 30,
  recurrenceRule: "FREQ=WEEKLY",
  cancelled: false,
});

const NOW = new Date("2026-01-14T12:00:00Z");

describe("buildStreamRows", () => {
  it("puts the next occurrence first, then the past newest first", () => {
    const { rows } = buildStreamRows({
      meeting: weekly("2025-12-24T15:00:00Z"),
      exceptions: [],
      notes: [{ id: "n1", meetingOccurrenceStart: new Date("2025-12-31T15:00:00Z") }],
      now: NOW,
    });
    expect(rows.map((r) => [r.originalStart.slice(0, 10), r.kind, r.noteId])).toEqual([
      ["2026-01-14", "upcoming", null],
      ["2026-01-07", "past", null],
      ["2025-12-31", "past", "n1"],
      ["2025-12-24", "past", null],
    ]);
  });

  it("marks the next occurrence as this week when it is within seven days", () => {
    const { rows } = buildStreamRows({
      meeting: weekly("2026-01-07T15:00:00Z"),
      exceptions: [],
      notes: [],
      now: NOW,
    });
    expect(rows[0]).toMatchObject({ kind: "upcoming", soon: true });
  });

  it("shows a cancelled week struck out, and keeps its note", () => {
    const { rows } = buildStreamRows({
      meeting: weekly("2025-12-24T15:00:00Z"),
      exceptions: [
        { originalStart: new Date("2025-12-31T15:00:00Z"), overrideStart: null, overrideDurationMin: null, cancelled: true },
      ],
      notes: [{ id: "n1", meetingOccurrenceStart: new Date("2025-12-31T15:00:00Z") }],
      now: NOW,
    });
    expect(rows.find((r) => r.originalStart.startsWith("2025-12-31"))).toMatchObject({
      kind: "cancelled",
      noteId: "n1",
    });
  });

  it("leaves out a cancelled future week that has no note", () => {
    const { rows } = buildStreamRows({
      meeting: weekly("2026-01-07T15:00:00Z"),
      exceptions: [
        { originalStart: new Date("2026-01-21T15:00:00Z"), overrideStart: null, overrideDurationMin: null, cancelled: true },
      ],
      notes: [],
      now: NOW,
    });
    expect(rows.some((r) => r.originalStart.startsWith("2026-01-21"))).toBe(false);
    expect(rows[0]!.originalStart.startsWith("2026-01-14")).toBe(true);
  });

  it("bounds the past rows and counts the rest", () => {
    const { rows, earlierCount } = buildStreamRows({
      meeting: weekly("2025-10-01T15:00:00Z"),
      exceptions: [],
      notes: [],
      now: NOW,
      pastLimit: 3,
    });
    expect(rows).toHaveLength(4);
    expect(earlierCount).toBe(12);
  });

  it("shows a one-off as a single row", () => {
    const { rows, earlierCount } = buildStreamRows({
      meeting: { ...weekly("2026-01-05T15:00:00Z"), recurrenceRule: null },
      exceptions: [],
      notes: [{ id: "n1", meetingOccurrenceStart: new Date("2026-01-05T15:00:00Z") }],
      now: NOW,
    });
    expect(rows).toEqual([expect.objectContaining({ kind: "past", noteId: "n1" })]);
    expect(earlierCount).toBe(0);
  });

  it("shows a cancelled one-off with its notes", () => {
    const { rows } = buildStreamRows({
      meeting: { ...weekly("2026-01-05T15:00:00Z"), recurrenceRule: null, cancelled: true },
      exceptions: [],
      notes: [{ id: "n1", meetingOccurrenceStart: new Date("2026-01-05T15:00:00Z") }],
      now: NOW,
    });
    expect(rows[0]).toMatchObject({ kind: "past", noteId: "n1" });
  });

  it("treats every coming week of a cancelled series as cancelled", () => {
    const { rows } = buildStreamRows({
      meeting: { ...weekly("2026-01-07T15:00:00Z"), cancelled: true },
      exceptions: [],
      notes: [],
      now: NOW,
    });
    expect(rows.every((r) => r.kind !== "upcoming")).toBe(true);
  });

  it("keeps a note whose week is not on the repeat schedule", () => {
    const { rows } = buildStreamRows({
      meeting: weekly("2026-01-07T15:00:00Z"),
      exceptions: [],
      notes: [{ id: "odd", meetingOccurrenceStart: new Date("2026-01-03T09:00:00Z") }],
      now: NOW,
    });
    expect(rows.some((r) => r.noteId === "odd")).toBe(true);
  });

  it("shows a moved week at its new time", () => {
    const { rows } = buildStreamRows({
      meeting: weekly("2026-01-07T15:00:00Z"),
      exceptions: [
        {
          originalStart: new Date("2026-01-14T15:00:00Z"),
          overrideStart: new Date("2026-01-15T18:00:00Z"),
          overrideDurationMin: null,
          cancelled: false,
        },
      ],
      notes: [],
      now: NOW,
    });
    expect(rows[0]).toMatchObject({ originalStart: "2026-01-14T15:00:00.000Z", startIso: "2026-01-15T18:00:00.000Z" });
  });
});

describe("firstLine", () => {
  it("takes the first line that has text", () => {
    expect(firstLine("\n  \n Onboarding plan \nsecond")).toBe("Onboarding plan");
  });

  it("is null for an empty note", () => {
    expect(firstLine("  \n ")).toBeNull();
  });

  it("cuts a long line", () => {
    const out = firstLine("a".repeat(200), 20)!;
    expect(out).toHaveLength(20);
    expect(out.endsWith("…")).toBe(true);
  });
});
