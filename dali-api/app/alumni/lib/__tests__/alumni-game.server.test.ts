import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/members/lib/contact-email.server", () => ({ chooseContactEmail: vi.fn() }));
vi.mock("~/lib/user-email.server", () => ({ normalizeEmailAddress: (a: string) => a.trim().toLowerCase() }));

import { loadQuestState } from "../alumni-game.server";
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
});
