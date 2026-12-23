import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isProjectMember: vi.fn(), currentTerm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm, isCore, isProjectMember } from "~/lib/roles";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";

const findAssignment = prisma.projectAssignment.findFirst as unknown as ReturnType<typeof vi.fn>;
const meeting = { organizerId: "org", projectId: "p1" };
const as = (sub: string) => getAttendanceCaps({ user: { sub } }, meeting);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(currentTerm).mockResolvedValue({ id: "t-now" } as never);
  findAssignment.mockResolvedValue(null);
});

describe("getAttendanceCaps", () => {
  it("lets the organizer mark and see times", async () => {
    expect(await as("org")).toEqual({ canMark: true, canSeeTimes: true, isCoreOrAdmin: false, isOrganizer: true });
  });

  it("lets Core mark and see times", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await as("core")).toEqual({ canMark: true, canSeeTimes: true, isCoreOrAdmin: true, isOrganizer: false });
  });

  it("lets a P3 mentor on the project this term see times", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    findAssignment.mockResolvedValue({ id: "pa" });
    expect(await as("mentor")).toMatchObject({ canMark: true, canSeeTimes: true });
    expect(findAssignment).toHaveBeenCalledWith({
      where: { userId: "mentor", projectId: "p1", termId: "t-now", level: "P3" },
      select: { id: true },
    });
  });

  it("lets a plain project member, or a mentor from another term, mark without times", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await as("member")).toMatchObject({ canMark: true, canSeeTimes: false });
  });

  it("gives an attendee neither", async () => {
    expect(await as("attendee")).toEqual({ canMark: false, canSeeTimes: false, isCoreOrAdmin: false, isOrganizer: false });
  });

  it("skips project checks for a meeting with no project", async () => {
    const caps = await getAttendanceCaps({ user: { sub: "x" } }, { organizerId: "org", projectId: null });
    expect(caps).toMatchObject({ canMark: false, canSeeTimes: false });
    expect(isProjectMember).not.toHaveBeenCalled();
    expect(findAssignment).not.toHaveBeenCalled();
  });

  it("finds no mentor when there's no current term", async () => {
    vi.mocked(currentTerm).mockResolvedValue(null);
    expect(await as("mentor")).toMatchObject({ canSeeTimes: false });
    expect(findAssignment).not.toHaveBeenCalled();
  });
});
