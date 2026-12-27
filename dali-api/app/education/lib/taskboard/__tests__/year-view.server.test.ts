import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { loadEducationYearView } from "../year-view.server";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as { term: { findMany: Fn }; educationOffering: { findMany: Fn } };

const term = (code: string, year: number, season: string, start: string, end: string) => ({
  id: code,
  code,
  year,
  season,
  startDate: new Date(`${start}T00:00:00Z`),
  endDate: new Date(`${end}T00:00:00Z`),
});
const TERMS = [
  term("26F", 2026, "F", "2026-09-14", "2026-11-21"),
  term("27W", 2027, "W", "2027-01-04", "2027-03-13"),
];

beforeEach(() => {
  vi.clearAllMocks();
  db.term.findMany.mockResolvedValue(TERMS);
  db.educationOffering.findMany.mockResolvedValue([]);
});

describe("loadEducationYearView", () => {
  it("derives the academic year from the current term and builds term and interim columns", async () => {
    vi.mocked(currentTerm).mockResolvedValue({ year: 2027, season: "W" } as never);
    const view = await loadEducationYearView();
    expect(view).toMatchObject({ academicYear: 2026, startsOn: "2026-09-14", endsOn: "2027-03-13" });
    expect(view.columns.map((c) => c.label)).toEqual(["26F", "Interim", "27W"]);
  });

  it("uses an explicit academic year without asking for the current term", async () => {
    const view = await loadEducationYearView({ academicYear: 2026 });
    expect(view.academicYear).toBe(2026);
    expect(currentTerm).not.toHaveBeenCalled();
  });

  it("returns no columns or offerings when the year has no terms", async () => {
    const view = await loadEducationYearView({ academicYear: 2031 });
    expect(view).toEqual({ academicYear: 2031, startsOn: null, endsOn: null, columns: [], offerings: [] });
    expect(db.educationOffering.findMany).not.toHaveBeenCalled();
  });

  it("returns offerings that overlap the year with Eastern session dates, skipping archived ones", async () => {
    db.educationOffering.findMany.mockResolvedValue([
      {
        id: "o1",
        title: "Figma basics",
        type: "Miniseries",
        status: "Published",
        iconEmoji: null,
        startsAt: new Date("2026-10-06T22:00:00Z"),
        endsAt: new Date("2026-11-03T22:00:00Z"),
        sessions: [{ id: "s1", sequence: 1, title: null, datetime: new Date("2026-10-07T01:30:00Z") }],
      },
    ]);
    const view = await loadEducationYearView({ academicYear: 2026 });
    expect(db.educationOffering.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: { not: "Archived" } }) }),
    );
    expect(view.offerings).toEqual([
      {
        id: "o1",
        title: "Figma basics",
        type: "Miniseries",
        status: "Published",
        iconEmoji: null,
        startsOn: "2026-10-06",
        endsOn: "2026-11-03",
        sessions: [{ id: "s1", sequence: 1, title: null, date: "2026-10-06" }],
      },
    ]);
  });
});
