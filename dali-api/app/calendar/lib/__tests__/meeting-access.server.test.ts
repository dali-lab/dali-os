import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isProjectMember: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { canManageMeeting, canViewMeeting } from "../meeting-access.server";

const meeting = { id: "m1", organizerId: "org", projectId: "p1", participantUserIds: ["guest"] };
const attendance = prisma.meetingAttendance.findFirst as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  attendance.mockResolvedValue(null);
});

describe("canManageMeeting", () => {
  it("lets the organizer, Core and project members manage", async () => {
    expect(await canManageMeeting("org", meeting)).toBe(true);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canManageMeeting("core", meeting)).toBe(true);
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await canManageMeeting("pm", meeting)).toBe(true);
    expect(isProjectMember).toHaveBeenCalledWith("pm", "p1", undefined);
  });

  it("refuses everyone else, and skips the project check for a project-less meeting", async () => {
    expect(await canManageMeeting("guest", meeting)).toBe(false);
    vi.mocked(isProjectMember).mockClear();
    expect(await canManageMeeting("guest", { ...meeting, projectId: null })).toBe(false);
    expect(isProjectMember).not.toHaveBeenCalled();
  });
});

describe("canViewMeeting", () => {
  it("lets a participant view without managing", async () => {
    expect(await canViewMeeting("guest", meeting)).toBe(true);
    expect(await canManageMeeting("guest", meeting)).toBe(false);
  });

  it("lets someone on an occurrence's roster view, by preloaded ids or by lookup", async () => {
    expect(await canViewMeeting("walkin", { ...meeting, attendeeUserIds: ["walkin"] })).toBe(true);
    expect(attendance).not.toHaveBeenCalled();
    attendance.mockResolvedValue({ id: "a1" });
    expect(await canViewMeeting("walkin", meeting)).toBe(true);
  });

  it("refuses a stranger", async () => {
    expect(await canViewMeeting("stranger", meeting)).toBe(false);
    expect(await canViewMeeting("stranger", { ...meeting, attendeeUserIds: [] })).toBe(false);
  });
});
