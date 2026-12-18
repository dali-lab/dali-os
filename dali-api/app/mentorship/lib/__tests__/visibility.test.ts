import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isLabMentor: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: { mentorshipPair: { findFirst: vi.fn() } } }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));

import { currentTerm, isCore, isLabMentor } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { canViewMentorNote, canViewMentorship } from "../visibility";

const access = (canView: boolean) => ({ canView, canEdit: false, canComment: false });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isLabMentor).mockResolvedValue(false);
});

describe("canViewMentorNote with a Drive page", () => {
  it("follows page access, not roles, once the note has a page", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(access(true));

    expect(await canViewMentorNote("u1", { mentorId: "u2", pageId: "p1" })).toBe(true);
    expect(getPageAccess).toHaveBeenCalledWith("u1", "p1");
    expect(isLabMentor).not.toHaveBeenCalled();
  });

  it("denies a mentee, who the Mentorship root excludes, even if they authored nothing", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(access(false));

    expect(await canViewMentorNote("mentee", { mentorId: "u2", pageId: "p1" })).toBe(false);
  });

  it("denies a lab mentor the page does not admit", async () => {
    vi.mocked(isLabMentor).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue(access(false));

    expect(await canViewMentorNote("u1", { mentorId: "u2", pageId: "p1" })).toBe(false);
  });
});

describe("canViewMentorNote before migration", () => {
  it("lets Core, the author and any lab mentor read", async () => {
    vi.mocked(isCore).mockResolvedValueOnce(true);
    expect(await canViewMentorNote("core", { mentorId: "u2", pageId: null })).toBe(true);

    expect(await canViewMentorNote("u2", { mentorId: "u2", pageId: null })).toBe(true);

    vi.mocked(isLabMentor).mockResolvedValue(true);
    expect(await canViewMentorNote("u3", { mentorId: "u2" })).toBe(true);
    expect(getPageAccess).not.toHaveBeenCalled();
  });

  it("denies everyone else", async () => {
    expect(await canViewMentorNote("mentee", { mentorId: "u2", pageId: null })).toBe(false);
  });
});

describe("canViewMentorship", () => {
  beforeEach(() => {
    vi.mocked(currentTerm).mockResolvedValue({ id: "t1" } as never);
    vi.mocked(prisma.mentorshipPair.findFirst).mockResolvedValue(null as never);
  });

  it("lets Core and lab mentors in", async () => {
    vi.mocked(isCore).mockResolvedValueOnce(true);
    expect(await canViewMentorship("core")).toBe(true);
    vi.mocked(isLabMentor).mockResolvedValue(true);
    expect(await canViewMentorship("p3")).toBe(true);
  });

  it("lets in anyone paired as a mentor this term, whatever their level, so a P1 can open their own mentee's notes", async () => {
    vi.mocked(prisma.mentorshipPair.findFirst).mockResolvedValue({ id: "pair1" } as never);
    expect(await canViewMentorship("p1-mentor")).toBe(true);
    expect(prisma.mentorshipPair.findFirst).toHaveBeenCalledWith({
      where: { mentorUserId: "p1-mentor", termId: "t1" },
      select: { id: true },
    });
  });

  it("keeps out everyone else, including a mentee and anyone when there is no term", async () => {
    expect(await canViewMentorship("mentee")).toBe(false);
    vi.mocked(currentTerm).mockResolvedValue(null as never);
    expect(await canViewMentorship("anyone")).toBe(false);
  });
});
