import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: (...a: unknown[]) => mockRoles(...a) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: (...a: unknown[]) => mockFlag(...a) }));
vi.mock("~/lib/auth", () => ({
  requireAuth: (...a: unknown[]) => mockRequireAuth(...a),
  isImpersonating: (...a: unknown[]) => mockImpersonating(...a),
  impersonationAllowsWrites: () => mockWrites(),
}));
const mockQuestState = vi.hoisted(() => vi.fn());
vi.mock("~/alumni/lib/alumni-game.server", async (orig) => ({
  ...(await orig<typeof import("~/alumni/lib/alumni-game.server")>()),
  loadQuestState: (...a: unknown[]) => mockQuestState(...a),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => v) }));
vi.mock("~/members/lib/profile-update.server", () => ({ updateProfileFields: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { updateProfileFields } from "~/members/lib/profile-update.server";
import {
  advanceOnboardingStep,
  alumniLandingFor,
  backToStart,
  choosePath,
  loadOnboardingProgress,
  markLabStepIfUnset,
  finishOnboarding,
  loadOnboarding,
  saveAbout,
  saveBasedIn,
  saveStudy,
  saveWorkSlot,
} from "../alumni-onboarding.server";
import { openToPatch } from "~/members/lib/open-to";

const db = mockedPrisma();

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.user.updateMany.mockResolvedValue({ count: 1 } as never);
  db.workExperience.updateMany.mockResolvedValue({ count: 1 } as never);
});

const mockRoles = vi.hoisted(() => vi.fn());
const mockFlag = vi.hoisted(() => vi.fn());
const mockRequireAuth = vi.hoisted(() => vi.fn());
const mockImpersonating = vi.hoisted(() => vi.fn());
const mockWrites = vi.hoisted(() => vi.fn());

const requestFor = () => new Request("https://os.example/login");

describe("alumniLandingFor", () => {
  beforeEach(() => {
    mockRoles.mockResolvedValue({ isAlumni: true });
    mockFlag.mockResolvedValue(true);
    mockRequireAuth.mockResolvedValue({ ok: false });
    mockImpersonating.mockReturnValue(false);
    mockWrites.mockReturnValue(false);
    db.user.findUnique.mockResolvedValue({ alumniOnboardedAt: null } as never);
  });

  it("sends an un-onboarded alum to onboarding with the requested page as next", async () => {
    expect(await alumniLandingFor("u1", "/projects?x=1", requestFor())).toBe(
      "/alumni/onboarding?next=%2Fprojects%3Fx%3D1",
    );
    expect(mockFlag).toHaveBeenCalledWith("alumni-onboarding-v5", "u1", { isAlumni: true }, expect.any(Request));
  });

  it("reads onboarding state fresh from the user row", async () => {
    await alumniLandingFor("u1", "/", requestFor());
    expect(db.user.findUnique).toHaveBeenCalledWith({ where: { id: "u1" }, select: { alumniOnboardedAt: true } });
  });

  it("lands on the requested page when the flag is off", async () => {
    mockFlag.mockResolvedValue(false);
    expect(await alumniLandingFor("u1", "/projects", requestFor())).toBe("/projects");
  });

  it("lands on the requested page for someone who is not an alum, including Core and Admin alumni", async () => {
    mockRoles.mockResolvedValue({ isAlumni: false });
    expect(await alumniLandingFor("u1", "/projects", requestFor())).toBe("/projects");
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it("lands on the requested page once onboarded", async () => {
    db.user.findUnique.mockResolvedValue({ alumniOnboardedAt: new Date() } as never);
    expect(await alumniLandingFor("u1", "/projects", requestFor())).toBe("/projects");
  });

  it("lands on the requested page when the user row is missing", async () => {
    db.user.findUnique.mockResolvedValue(null);
    expect(await alumniLandingFor("u1", "/projects", requestFor())).toBe("/projects");
  });

  it("skips onboarding while impersonating without write access", async () => {
    mockRequireAuth.mockResolvedValue({ ok: true });
    mockImpersonating.mockReturnValue(true);
    expect(await alumniLandingFor("u1", "/projects", requestFor())).toBe("/projects");
  });

  it("still opens onboarding when impersonating with write access", async () => {
    mockRequireAuth.mockResolvedValue({ ok: true });
    mockImpersonating.mockReturnValue(true);
    mockWrites.mockReturnValue(true);
    expect(await alumniLandingFor("u1", "/projects", requestFor())).toBe("/alumni/onboarding?next=%2Fprojects");
  });

  it("replaces an unsafe requested path with home", async () => {
    expect(await alumniLandingFor("u1", "//evil.example", requestFor())).toBe("/alumni/onboarding?next=%2F");
    expect(await alumniLandingFor("u1", "https://evil.example", requestFor())).toBe("/alumni/onboarding?next=%2F");
  });

  it("does not nest onboarding inside itself", async () => {
    expect(await alumniLandingFor("u1", "/alumni/onboarding?next=%2F", requestFor())).toBe("/alumni/onboarding?next=%2F");
  });
});

describe("step tracking", () => {
  it("advances only forward from the earlier steps, a saved lab step or nothing", async () => {
    await advanceOnboardingStep("u1", "about");
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: "u1",
        OR: [{ alumniOnboardingStep: null }, { alumniOnboardingStep: { in: ["lab", "email", "details"] } }],
      },
      data: { alumniOnboardingStep: "about" },
    });
  });

  it("never matches a later step when advancing to details", async () => {
    await advanceOnboardingStep("u1", "details");
    const where = db.user.updateMany.mock.calls[0]![0]!.where as { OR: { alumniOnboardingStep: unknown }[] };
    expect(where.OR[1]).toEqual({ alumniOnboardingStep: { in: ["lab", "email"] } });
  });

  it("choosing the form advances to email, and choosing the lab overwrites", async () => {
    await choosePath("u1", "form");
    expect(db.user.updateMany.mock.calls[0]![0]!.data).toEqual({ alumniOnboardingStep: "email" });
    await choosePath("u1", "lab");
    expect(db.user.updateMany).toHaveBeenLastCalledWith({
      where: { id: "u1", alumniOnboardedAt: null },
      data: { alumniOnboardingStep: "lab" },
    });
  });

  it("clears the step on back to start", async () => {
    await backToStart("u1");
    expect(db.user.updateMany).toHaveBeenCalledWith({ where: { id: "u1" }, data: { alumniOnboardingStep: null } });
  });

  it("marks the lab step only when nothing is saved", async () => {
    await markLabStepIfUnset("u1");
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", alumniOnboardingStep: null, alumniOnboardedAt: null },
      data: { alumniOnboardingStep: "lab" },
    });
  });

  it("returns the saved step and quest progress, dropping unknown steps", async () => {
    mockQuestState.mockResolvedValue({ profile: { name: "Ada", email: null } });
    db.user.findUnique.mockResolvedValue({ alumniOnboardingStep: "about" } as never);
    expect(await loadOnboardingProgress("u1")).toEqual({ step: "about", labAnswered: 1, labTotal: 18 });
    db.user.findUnique.mockResolvedValue({ alumniOnboardingStep: "bogus" } as never);
    expect((await loadOnboardingProgress("u1")).step).toBeNull();
  });
});

describe("finishOnboarding", () => {
  const choices = { coffeeChats: true, resumeReviews: true, partnerReferrals: false, mentoring: false, speaking: true };

  it("writes through the shared updater and stamps the finish time once", async () => {
    await finishOnboarding("u1", choices);
    expect(updateProfileFields).toHaveBeenCalledWith("u1", { openTo: openToPatch(choices) }, { allowNetId: false });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", alumniOnboardedAt: null },
      data: { alumniOnboardedAt: expect.any(Date) },
    });
  });

  it("does not stamp the finish time when the updater rejects", async () => {
    vi.mocked(updateProfileFields).mockRejectedValueOnce(new Error("bad"));
    await expect(finishOnboarding("u1", choices)).rejects.toThrow("bad");
    expect(db.user.updateMany).not.toHaveBeenCalled();
  });
});

describe("saveAbout", () => {
  it("hands the interests to the shared updater", async () => {
    const about = { funFact: "a", outsideOfWork: "b", askMeAbout: ["c"] };
    await saveAbout("u1", about);
    expect(updateProfileFields).toHaveBeenCalledWith("u1", about, { allowNetId: false });
  });
});

describe("saveWorkSlot", () => {
  const base = { id: "", position: "Designer", company: "Spotify", year: "" };

  it("rejects a missing role or company and an overlong one", async () => {
    await expect(saveWorkSlot("u1", { ...base, slot: "now", position: " " })).rejects.toMatchObject({ status: 400 });
    await expect(saveWorkSlot("u1", { ...base, slot: "now", company: "" })).rejects.toMatchObject({ status: 400 });
    await expect(saveWorkSlot("u1", { ...base, slot: "now", company: "x".repeat(121) })).rejects.toMatchObject({
      status: 400,
    });
    expect(db.workExperience.create).not.toHaveBeenCalled();
  });

  it("adds a current job when there is none", async () => {
    await saveWorkSlot("u1", { ...base, slot: "now" });
    expect(db.workExperience.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: "u1", company: "Spotify", position: "Designer" }),
    });
  });

  it("edits the current job scoped to the owner", async () => {
    await saveWorkSlot("u1", { ...base, slot: "now", id: "w1" });
    expect(db.workExperience.updateMany).toHaveBeenCalledWith({
      where: { id: "w1", userId: "u1", endDate: null },
      data: { position: "Designer", company: "Spotify" },
    });
  });

  it("needs a four digit year to add an earlier job", async () => {
    await expect(saveWorkSlot("u1", { ...base, slot: "before" })).rejects.toMatchObject({ status: 400 });
    await expect(saveWorkSlot("u1", { ...base, slot: "before", year: "23" })).rejects.toMatchObject({ status: 400 });
    await saveWorkSlot("u1", { ...base, slot: "before", year: "2023" });
    const date = new Date(Date.UTC(2023, 0, 1));
    expect(db.workExperience.create).toHaveBeenCalledWith({
      data: { userId: "u1", company: "Spotify", position: "Designer", startDate: date, endDate: date },
    });
  });

  it("moves an earlier job's end to the new year and pulls the start back with it", async () => {
    db.workExperience.findFirst.mockResolvedValue({
      startDate: new Date(Date.UTC(2023, 5, 1)),
      endDate: new Date(Date.UTC(2023, 8, 1)),
    } as never);
    await saveWorkSlot("u1", { ...base, slot: "before", id: "w2", year: "2022" });
    const end = new Date(Date.UTC(2022, 8, 1));
    expect(db.workExperience.updateMany).toHaveBeenCalledWith({
      where: { id: "w2", userId: "u1" },
      data: { position: "Designer", company: "Spotify", endDate: end, startDate: end },
    });
  });

  it("refuses to edit a job that is not the member's", async () => {
    db.workExperience.findFirst.mockResolvedValue(null);
    await expect(saveWorkSlot("u1", { ...base, slot: "before", id: "other" })).rejects.toMatchObject({ status: 400 });
    expect(db.workExperience.updateMany).not.toHaveBeenCalled();
  });
});

describe("loadOnboarding", () => {
  const user = {
    firstName: "Ada",
    lastName: "Lovelace",
    classYear: 2024,
    majors: ["Computer Science", "Studio Art"],
    minors: ["Economics"],
    hometown: "Portland",
    currentLocation: "Brooklyn, New York",
    currentLocationGeonameId: 5110302,
    currentLocationLat: 40.6,
    currentLocationCity: "New York",
    currentLocationRegion: "New York",
    currentLocationCountry: "United States",
    daliEmail: "ada@dali.dartmouth.edu",
    dartmouthEmail: null,
    personalEmail: "ada@example.com",
    preferredEmail: null,
    linkedinUrl: null,
    personalSite: "https://ada.example.com",
    birthday: new Date(Date.UTC(2001, 5, 5)),
    dietaryRestrictions: "Vegetarian",
    photoUrl: null,
    funFact: null,
    outsideOfWork: null,
    askMeAbout: ["Grad school"],
    openToCoffeeChats: true,
    openToResumeReviews: false,
    openToPortfolioReviews: true,
    openToPartnerReferrals: false,
    openToMentoring: false,
    openToSpeaking: true,
    workExperiences: [
      { id: "w1", company: "Spotify", position: "Product designer", location: "New York", endDate: null },
      { id: "w2", company: "Etsy", position: "Design intern", location: null, endDate: new Date(Date.UTC(2023, 7, 1)) },
    ],
    projectAssignments: [
      { project: { id: "p1", name: "Habitat Map" }, term: { id: "t1", sortKey: 1 }, domain: { displayName: "Development" } },
    ],
  };

  beforeEach(() => {
    db.user.findUniqueOrThrow.mockResolvedValue(user as never);
    db.user.count.mockResolvedValueOnce(31).mockResolvedValueOnce(4);
  });

  it("prefills the rows, the name tag and the worth-a-look counts from real data", async () => {
    const data = await loadOnboarding("u1");
    expect(data).toMatchObject({
      firstName: "Ada",
      funFact: "",
      outsideOfWork: "",
      askMeAbout: ["Grad school"],
      dali: { projectCount: 1, termCount: 1, projectNames: ["Habitat Map"], rolesLine: "Development" },
      now: { id: "w1", position: "Product designer", company: "Spotify", year: null },
      before: { id: "w2", year: 2023 },
      nameTag: { name: "Ada Lovelace '24", subtitle: "Product designer, Spotify" },
      worthALook: {
        connect: { title: "Alumni in New York", detail: "31 nearby on Map" },
        peers: { detail: "4 people who also worked on Habitat Map" },
      },
    });
  });

  it("lists projects still on Legacy with their terms, and the roles that can be picked", async () => {
    db.projectAssignment.findMany.mockResolvedValueOnce([
      { project: { id: "p9", name: "Rauner Archive" }, term: { code: "20F", sortKey: 1 } },
      { project: { id: "p9", name: "Rauner Archive" }, term: { code: "21W", sortKey: 2 } },
    ] as never);
    db.domain.findMany.mockResolvedValueOnce([
      { id: "d1", displayName: "Design" },
      { id: "d2", displayName: "Development" },
    ] as never);
    const data = await loadOnboarding("u1");
    expect(data.legacyProjects).toEqual([{ projectId: "p9", name: "Rauner Archive", terms: ["20F", "21W"] }]);
    expect(data.roleOptions).toEqual([
      { id: "d1", label: "Design" },
      { id: "d2", label: "Development" },
    ]);
  });

  it("leaves Legacy out of the roles line", async () => {
    db.user.findUniqueOrThrow.mockResolvedValue({
      ...user,
      projectAssignments: [
        { project: { id: "p1", name: "Habitat Map" }, term: { id: "t1", sortKey: 1 }, domain: { id: "domain_legacy", displayName: "Legacy" } },
        { project: { id: "p2", name: "Hood AR" }, term: { id: "t2", sortKey: 2 }, domain: { id: "d1", displayName: "Design" } },
      ],
    } as never);
    expect((await loadOnboarding("u1")).dali.rolesLine).toBe("Design");
  });

  it("loads the study lists, based in, links and event details", async () => {
    expect(await loadOnboarding("u1")).toMatchObject({
      majors: ["Computer Science", "Studio Art"],
      minors: ["Economics"],
      basedIn: { currentLocation: "Brooklyn, New York", currentLocationGeonameId: 5110302 },
      linkedinUrl: "",
      personalSite: "https://ada.example.com",
      birthday: "2001-06-05",
      dietaryRestrictions: "Vegetarian",
    });
  });

  it("reads resume reviews as on when either of the two columns is on", async () => {
    expect((await loadOnboarding("u1")).openTo).toEqual({
      coffeeChats: true,
      resumeReviews: true,
      partnerReferrals: false,
      mentoring: false,
      speaking: true,
    });
  });

  it("falls back to plain copy when there is nothing to count", async () => {
    db.user.count.mockReset();
    db.user.findUniqueOrThrow.mockResolvedValue({
      ...user,
      currentLocationCity: null,
      workExperiences: [],
      projectAssignments: [],
    } as never);
    const data = await loadOnboarding("u1");
    expect(db.user.count).not.toHaveBeenCalled();
    expect(data.worthALook.connect).toEqual({ title: "Alumni near you", detail: "See who is around on Map" });
    expect(data.worthALook.peers.detail).toBe("Find people who worked on the same projects");
    expect(data.now).toBeNull();
    expect(data.nameTag.subtitle).toBeNull();
  });
});

describe("profile saves", () => {
  it("saves the class year with the majors and minors lists", async () => {
    await saveStudy("u1", { classYear: "2024", majors: ["CS"], minors: [] });
    expect(updateProfileFields).toHaveBeenCalledWith(
      "u1",
      { classYear: "2024", majors: ["CS"], minors: [] },
      { allowNetId: false },
    );
  });

  it("passes the picked city through to the shared location save", async () => {
    await saveBasedIn("u1", { currentLocation: "Brooklyn, New York", currentLocationGeonameId: "5110302" });
    expect(updateProfileFields).toHaveBeenCalledWith(
      "u1",
      { currentLocation: "Brooklyn, New York", currentLocationGeonameId: "5110302" },
      { allowNetId: false },
    );
  });

  it("saves links, birthday and dietary with the about step", async () => {
    const about = {
      funFact: "",
      outsideOfWork: "",
      askMeAbout: [],
      linkedinUrl: "https://linkedin.com/in/ada",
      personalSite: "",
      birthday: "2001-06-05",
      dietaryRestrictions: "Vegetarian",
    };
    await saveAbout("u1", about);
    expect(updateProfileFields).toHaveBeenCalledWith("u1", about, { allowNetId: false });
  });

});
