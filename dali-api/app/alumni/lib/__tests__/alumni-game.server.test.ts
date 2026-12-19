import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/members/lib/contact-email.server", () => ({ chooseContactEmail: vi.fn() }));
vi.mock("~/lib/user-email.server", () => ({ normalizeEmailAddress: (a: string) => a.trim().toLowerCase() }));

vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));

import {
  confirmQuestField,
  loadDaliHistoryLines,
  loadQuestState,
  markAlumniOnboarded,
  payQuestCoins,
  questProgress,
  setPreferredEmail,
} from "../alumni-game.server";
import { getUserRoles } from "~/lib/roles";
import { chooseContactEmail } from "~/members/lib/contact-email.server";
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
    alumniConfirmedFields: [],
  } as never);
  vi.mocked(prisma.user.findUnique).mockResolvedValue({ alumniConfirmedFields: [] } as never);
  vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.workExperience.findMany).mockResolvedValue([]);
  vi.mocked(prisma.term.findMany).mockResolvedValue([]);
  vi.mocked(prisma.projectAssignment.findMany).mockResolvedValue([]);
  vi.mocked(prisma.coreAssignment.findMany).mockResolvedValue([]);
  vi.mocked(prisma.domainLeadAssignment.findMany).mockResolvedValue([]);
  vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never);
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
      alumniConfirmedFields: [],
    } as never);
    const { ctx } = await loadQuestState("u1");
    expect(ctx.emailOptions).toEqual([
      { address: "ada.lovelace@dali.dartmouth.edu", current: true },
      { address: "ada@example.com", current: false },
    ]);
  });
});

describe("loadQuestState for a current member", () => {
  beforeEach(() => {
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
    vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue({
      firstName: "Ada",
      lastName: "Lovelace",
      classYear: 2027,
      pronouns: "she/her",
      birthday: null,
      majors: ["Computer Science"],
      minors: [],
      askMeAbout: [],
      alumniConfirmedFields: [],
    } as never);
  });

  it("asks only member fields, counts what's on file, and skips the DALI history lookups", async () => {
    const { profile, ctx, member, answered } = await loadQuestState("u1");
    expect(member).toBe(true);
    expect(ctx.member).toBe(true);
    expect(ctx.rolesRound).toBeNull();
    expect(ctx.historyLines).toEqual([]);
    expect(prisma.projectAssignment.findMany).not.toHaveBeenCalled();
    expect(profile).toMatchObject({ name: "Ada Lovelace", pronouns: "she/her", classYear: "2027", majors: "Computer Science" });
    expect("email" in profile).toBe(false);
    expect("openTo" in profile).toBe(false);
    expect(answered).toEqual([]);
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

describe("confirmQuestField", () => {
  it("adds the key to the user's confirmed list once, without needing an avatar", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ alumniConfirmedFields: ["name"] } as never);
    await confirmQuestField("u1", "classYear");
    await confirmQuestField("u1", "name");
    expect(prisma.user.update).toHaveBeenCalledTimes(1);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { alumniConfirmedFields: { push: ["classYear"] } },
    });
  });
});

describe("loadQuestState and the record", () => {
  it("keeps a class year on record unanswered until confirmed, and shows it as the value to confirm", async () => {
    vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue({
      firstName: "Ada",
      lastName: "Lovelace",
      classYear: 2022,
      currentLocation: "Brooklyn",
      currentLocationGeonameId: null,
      majors: ["CS"],
      minors: [],
      askMeAbout: [],
      birthday: null,
      alumniConfirmedFields: [],
    } as never);
    const { profile, ctx } = await loadQuestState("u1");
    expect(profile.classYear).toBeNull();
    expect(profile.majors).toBeNull();
    expect(ctx.record).toMatchObject({ classYear: "2022", majors: "CS", currentLocation: "Brooklyn" });
    expect(ctx.placeOnRecord).toBe(false);
  });

  it("counts fields the form confirmed on the user, and the avatar's older list", async () => {
    vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue({
      firstName: "Ada",
      lastName: "Lovelace",
      classYear: 2022,
      majors: [],
      minors: [],
      askMeAbout: [],
      birthday: null,
      alumniConfirmedFields: ["classYear"],
    } as never);
    vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue({ confirmedFields: ["hometown"], skippedFields: [] } as never);
    const { profile } = await loadQuestState("u1");
    expect(profile.classYear).toBe("2022");
    expect(profile.hometown).toBe("none");
  });

  it("lists the current job and the one before it on record", async () => {
    vi.mocked(prisma.workExperience.findMany).mockResolvedValue([
      { company: "Google", position: "Designer", startDate: null, endDate: null },
      { company: "Etsy", position: "Intern", startDate: null, endDate: new Date("2023-01-01T00:00:00Z") },
    ] as never);
    const { ctx } = await loadQuestState("u1");
    expect(ctx.record).toMatchObject({ work: "Designer at Google", pastWork: "Intern at Etsy, until 2023" });
    expect(ctx.jobs).toEqual([
      { company: "Google", startMonth: "" },
      { company: "Etsy", startMonth: "" },
    ]);
  });
});

describe("loadDaliHistoryLines", () => {
  it("drops level codes, groups consecutive Core terms and title cases roles", async () => {
    vi.mocked(prisma.projectAssignment.findMany).mockResolvedValue([
      { project: { name: "Habitat" }, domain: { displayName: "digital arts design" }, term: { code: "22F", sortKey: 3 } },
    ] as never);
    vi.mocked(prisma.coreAssignment.findMany).mockResolvedValue([
      { term: { code: "24S", sortKey: 10 } },
      { term: { code: "24X", sortKey: 11 } },
      { term: { code: "25W", sortKey: 12 } },
    ] as never);
    vi.mocked(prisma.term.findMany).mockResolvedValue([{ sortKey: 3 }, { sortKey: 10 }, { sortKey: 11 }, { sortKey: 12 }] as never);
    expect(await loadDaliHistoryLines("u1")).toEqual(["22F: Habitat (Digital Arts Design)", "24S to 25W: Core"]);
  });

  it("keeps projects with unrecorded roles, listed without a role in term order", async () => {
    vi.mocked(prisma.projectAssignment.findMany).mockResolvedValue([
      { project: { name: "Habitat" }, domainId: "d1", domain: { displayName: "design" }, term: { code: "22F", sortKey: 3 } },
      { project: { name: "Seabird" }, domainId: "domain_legacy", domain: { displayName: "Legacy" }, term: { code: "22S", sortKey: 2 } },
    ] as never);
    vi.mocked(prisma.coreAssignment.findMany).mockResolvedValue([]);
    vi.mocked(prisma.term.findMany).mockResolvedValue([]);
    expect(await loadDaliHistoryLines("u1")).toEqual(["22S: Seabird", "22F: Habitat (Design)"]);
    expect(prisma.projectAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", project: { kind: "Standard" } } }),
    );
  });

  it("only reads Standard projects so non-project assignments are left out", async () => {
    await loadDaliHistoryLines("u1");
    expect(prisma.projectAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ project: { kind: "Standard" } }) }),
    );
  });
});

describe("setPreferredEmail", () => {
  it("sends an address through the shared contact email path", async () => {
    vi.mocked(chooseContactEmail).mockResolvedValue({ status: "code_sent" });
    expect(await setPreferredEmail("u1", " Ada@Example.com ")).toBe("code_sent");
    expect(chooseContactEmail).toHaveBeenCalledWith({ userId: "u1", address: "ada@example.com", request: undefined });
  });

  it("reports saved when the address is already the contact email or proven", async () => {
    vi.mocked(chooseContactEmail).mockResolvedValue({ status: "switched" });
    expect(await setPreferredEmail("u1", "ada@example.com")).toBe("saved");
  });

  it("never accepts a student @dartmouth.edu address", async () => {
    await expect(setPreferredEmail("u1", "ada.22@dartmouth.edu")).rejects.toThrow(/student/);
    expect(chooseContactEmail).not.toHaveBeenCalled();
  });
});

describe("questProgress", () => {
  const everyField = [
    "name", "email", "classYear", "currentLocation", "work", "pastWork", "history", "funFact", "askMeAbout",
    "outsideOfWork", "labGreeting", "majors", "minors", "hometown", "birthday", "dietaryRestrictions", "linkedinUrl", "personalSite", "openTo", "pronouns", "githubUsername", "phoneNumber",
  ];
  const done = () =>
    vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue({
      firstName: "Ada",
      lastName: "Lovelace",
      majors: [],
      minors: [],
      askMeAbout: [],
      birthday: null,
      alumniConfirmedFields: everyField,
    } as never);

  beforeEach(() => {
    (prisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.pixelAvatar.updateMany).mockResolvedValue({ count: 1 });
  });

  it("marks an alum onboarded once every question is answered", async () => {
    done();
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never);
    expect((await questProgress("u1")).percent).toBe(100);
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", alumniOnboardedAt: null },
      data: { alumniOnboardedAt: expect.any(Date) },
    });
  });

  it("never marks a Core member, admin or student onboarded at 100%, but still pays their completion bonus", async () => {
    done();
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
    expect((await questProgress("u1")).percent).toBe(100);
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(prisma.pixelAvatar.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", questCompletedAt: null },
      data: { questCompletedAt: expect.any(Date), coins: { increment: 25 } },
    });
  });
});

describe("payQuestCoins", () => {
  const profile = { name: "Ada Lovelace", funFact: "Wrote the first program", hometown: "", openTo: "skipped" } as never;
  const answered = ["name", "funFact", "openTo"];

  it("pays for each answered step that hasn't paid yet, skipping skips", async () => {
    vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue({ rewardedFields: ["name"], skippedFields: ["openTo"] } as never);
    vi.mocked(prisma.pixelAvatar.updateMany).mockResolvedValue({ count: 1 });
    expect(await payQuestCoins("u1", profile, answered)).toBe(5);
    expect(prisma.pixelAvatar.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", NOT: { rewardedFields: { hasSome: ["funFact"] } } },
      data: { coins: { increment: 5 }, rewardedFields: { push: ["funFact"] } },
    });
  });

  it("pays nothing for a member's fields that were already on their profile before the quest", async () => {
    const member = { name: "Ada Lovelace", pronouns: "she/her", hometown: "London" } as never;
    vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue({ rewardedFields: [], skippedFields: [] } as never);
    vi.mocked(prisma.pixelAvatar.updateMany).mockResolvedValue({ count: 1 });
    expect(await payQuestCoins("u1", member, ["pronouns"])).toBe(5);
    expect(prisma.pixelAvatar.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { coins: { increment: 5 }, rewardedFields: { push: ["pronouns"] } } }),
    );
  });

  it("pays nothing when every answer already paid", async () => {
    vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue({ rewardedFields: ["name", "funFact"], skippedFields: ["openTo"] } as never);
    expect(await payQuestCoins("u1", profile, answered)).toBe(0);
    expect(prisma.pixelAvatar.updateMany).not.toHaveBeenCalled();
  });

  it("pays nothing before the alum has an avatar", async () => {
    vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue(null);
    expect(await payQuestCoins("u1", profile, answered)).toBe(0);
    expect(prisma.pixelAvatar.updateMany).not.toHaveBeenCalled();
  });

  it("reports nothing paid when a parallel request already paid those steps", async () => {
    vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue({ rewardedFields: [], skippedFields: [] } as never);
    vi.mocked(prisma.pixelAvatar.updateMany).mockResolvedValue({ count: 0 });
    expect(await payQuestCoins("u1", profile, answered)).toBe(0);
  });
});

describe("questProgress coins", () => {
  it("pays the completion bonus with the first completion stamp", async () => {
    (prisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.pixelAvatar.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.user.findUniqueOrThrow).mockResolvedValue({
      firstName: "Ada",
      lastName: "Lovelace",
      majors: [],
      minors: [],
      askMeAbout: [],
      birthday: null,
      alumniConfirmedFields: [
        "name", "email", "classYear", "currentLocation", "work", "pastWork", "history", "funFact", "askMeAbout",
        "outsideOfWork", "labGreeting", "majors", "minors", "hometown", "birthday", "dietaryRestrictions", "linkedinUrl", "personalSite", "openTo",
      ],
    } as never);
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never);
    await questProgress("u1");
    expect(prisma.pixelAvatar.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", questCompletedAt: null },
      data: { questCompletedAt: expect.any(Date), coins: { increment: 25 } },
    });
  });
});
