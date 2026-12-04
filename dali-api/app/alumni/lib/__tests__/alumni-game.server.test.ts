import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/members/lib/contact-email.server", () => ({ chooseContactEmail: vi.fn() }));
vi.mock("~/lib/user-email.server", () => ({ normalizeEmailAddress: (a: string) => a.trim().toLowerCase() }));

import { loadQuestState, markAlumniOnboarded } from "../alumni-game.server";
import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue({
    firstName: "Ada",
    lastName: "Lovelace",
    personalEmail: "ada@example.com",
    daliEmail: "ada.lovelace@dali.dartmouth.edu",
    dartmouthEmail: "ada.lovelace.22@dartmouth.edu",
    preferredEmail: null,
    birthday: null,
    majors: [],
    minors: [],
    askMeAbout: [],
  } as never);
  vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.workExperience.count).mockResolvedValue(0);
  vi.mocked(prisma.projectAssignment.findMany).mockResolvedValue([]);
  vi.mocked(prisma.coreAssignment.findMany).mockResolvedValue([]);
  vi.mocked(prisma.domainLeadAssignment.findMany).mockResolvedValue([]);
});

describe("loadQuestState", () => {
  it("offers Tim the personal and DALI addresses, never the student @dartmouth.edu one", async () => {
    const { ctx } = await loadQuestState("u1");
    expect(ctx.emails).toEqual(["ada@example.com", "ada.lovelace@dali.dartmouth.edu"]);
  });

  it("lists one email choice per address with the current contact email first", async () => {
    vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue({
      firstName: "Ada",
      lastName: "Lovelace",
      email: "Ada.Lovelace@dali.dartmouth.edu",
      personalEmail: "ada@example.com",
      daliEmail: "ada.lovelace@dali.dartmouth.edu",
      dartmouthEmail: "ada.lovelace.22@dartmouth.edu",
      birthday: null,
      majors: [],
      minors: [],
      askMeAbout: [],
    } as never);
    const { ctx } = await loadQuestState("u1");
    expect(ctx.emailOptions).toEqual([
      { address: "ada.lovelace@dali.dartmouth.edu", current: true },
      { address: "ada@example.com", current: false },
    ]);
  });

  it("leaves Legacy roles out of Tim's history lines", async () => {
    await loadQuestState("u1");
    expect(prisma.projectAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", domainId: { not: "domain_legacy" } } }),
    );
  });
});

describe("markAlumniOnboarded", () => {
  beforeEach(() => {
    (prisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  });

  it("stamps the first completion and emits alumni.onboarded for the alum", async () => {
    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 });
    await markAlumniOnboarded("u1");
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", alumniOnboardedAt: null },
      data: { alumniOnboardedAt: expect.any(Date) },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "alumni.onboarded",
      entityId: "u1",
      actor: { kind: "member", userId: "u1" },
      data: {},
    });
  });

  it("emits nothing when the alum was already onboarded", async () => {
    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 0 });
    await markAlumniOnboarded("u1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    vi.mocked(prisma.user.updateMany).mockRejectedValue(new Error("boom"));
    await expect(markAlumniOnboarded("u1")).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
