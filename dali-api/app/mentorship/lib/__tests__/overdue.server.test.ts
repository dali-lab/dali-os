import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { mentorshipPair: { findMany: vi.fn() }, mentorNote: { findMany: vi.fn() } },
}));
vi.mock("~/lib/roles", () => ({ currentTermPhase: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTermPhase } from "~/lib/roles";
import { mentorsBehindCount, overdueNoteCount } from "../overdue.server";
import { weekStartForNumber } from "../week";

const m = prisma as any;
const term = { id: "t1", code: "26F", startDate: new Date("2026-09-14"), endDate: new Date("2026-11-20") };
const request = new Request("http://localhost/api/mentorship/count");

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-30T12:00:00Z"));
  m.mentorshipPair.findMany.mockResolvedValue([{ mentorUserId: "m1", menteeUserId: "e1", projectId: "p1", domainId: "d1" }]);
  m.mentorNote.findMany.mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

describe("overdueNoteCount", () => {
  it("counts the mentor's own missing notes for weeks already past", async () => {
    vi.mocked(currentTermPhase).mockResolvedValue({ state: "in-term", term } as any);

    expect(await overdueNoteCount("m1", request)).toBe(2);
    expect(m.mentorshipPair.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { termId: "t1", mentorUserId: "m1" } }),
    );
    expect(m.mentorNote.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { termId: "t1", mentorId: "m1" } }));
  });

  it("is zero between terms without querying notes", async () => {
    vi.mocked(currentTermPhase).mockResolvedValue({ state: "break", previous: term, next: null } as any);

    expect(await overdueNoteCount("m1", request)).toBe(0);
    expect(m.mentorNote.findMany).not.toHaveBeenCalled();
  });

  it("is zero when no terms exist", async () => {
    vi.mocked(currentTermPhase).mockResolvedValue({ state: "no-terms" });

    expect(await overdueNoteCount("m1", request)).toBe(0);
  });
});

describe("mentorsBehindCount", () => {
  const pair = (mentorUserId: string, menteeUserId: string) => ({ mentorUserId, menteeUserId, projectId: "p1", domainId: "d1" });
  const note = (mentorId: string, menteeId: string, week: number, vibe: string | null = "Good") => ({
    mentorId,
    menteeId,
    projectId: "p1",
    domainId: "d1",
    weekOf: weekStartForNumber(term.startDate, week),
    vibe,
  });

  it("counts mentors, not pairs, and catches gaps in past weeks", async () => {
    m.mentorshipPair.findMany.mockResolvedValue([pair("m1", "e1"), pair("m1", "e2"), pair("m2", "e3"), pair("m3", "e4")]);
    m.mentorNote.findMany.mockResolvedValue([
      note("m2", "e3", 1),
      note("m2", "e3", 2),
      note("m3", "e4", 1),
      note("m3", "e4", 2, null),
    ]);

    expect(await mentorsBehindCount(term)).toBe(2);
    expect(m.mentorshipPair.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { termId: "t1" } }));
  });

  it("does not count a mentor who has written past weeks but not the current one", async () => {
    m.mentorshipPair.findMany.mockResolvedValue([pair("m1", "e1")]);
    m.mentorNote.findMany.mockResolvedValue([note("m1", "e1", 1), note("m1", "e1", 2)]);

    expect(await mentorsBehindCount(term)).toBe(0);
  });
});
