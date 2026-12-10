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
vi.mock("~/members/lib/legacy-roles.server", () => ({
  loadRolesView: vi.fn(async () => ({ options: [], selected: [], fixed: [], coreLine: null, rows: [] })),
}));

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
  loadWorthALook,
  saveAbout,
  saveBasedIn,
  saveStudy,
  saveJob,
  saveWorkSlot,
  confirmDetails,
} from "../alumni-onboarding.server";
import { openToPatch } from "~/members/lib/open-to";

const db = mockedPrisma();

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.user.updateMany.mockResolvedValue({ count: 1 } as never);
  db.workExperience.updateMany.mockResolvedValue({ count: 1 } as never);
  db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: [] } as never);
  db.user.update.mockResolvedValue({} as never);
});

const mockRoles = vi.hoisted(() => vi.fn());
const mockFlag = vi.hoisted(() => vi.fn());
const mockRequireAuth = vi.hoisted(() => vi.fn());
const mockImpersonating = vi.hoisted(() => vi.fn());
const mockWrites = vi.hoisted(() => vi.fn());

const requestFor = () => new Request("https://os.example/login");

describe("alumniLandingFor", () => {
  beforeEach(() => {
    mockRoles.mockResolvedValue({ hasAlumniView: true });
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
    expect(mockFlag).toHaveBeenCalledWith("alumni-onboarding-v5", "u1", { hasAlumniView: true }, expect.any(Request));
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
    mockRoles.mockResolvedValue({ hasAlumniView: false });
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

  it("choosing the form advances to email, and choosing the lab never overwrites a form step", async () => {
    await choosePath("u1", "form");
    expect(db.user.updateMany.mock.calls[0]![0]!.data).toEqual({ alumniOnboardingStep: "email" });
    await choosePath("u1", "lab");
    expect(db.user.updateMany).toHaveBeenLastCalledWith({
      where: { id: "u1", alumniOnboardingStep: null, alumniOnboardedAt: null },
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
  const choices = { coffeeChats: true, resumeReviews: true, mentoring: false, speaking: true };

  it("writes through the shared updater and stamps the finish time once", async () => {
    await finishOnboarding("u1", choices);
    expect(updateProfileFields).toHaveBeenCalledWith("u1", { openTo: openToPatch(choices) }, { allowNetId: false });
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", alumniOnboardedAt: null },
      data: { alumniOnboardedAt: expect.any(Date) },
    });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { alumniConfirmedFields: { push: ["openTo"] } } });
  });

  it("does not stamp the finish time when the updater rejects", async () => {
    vi.mocked(updateProfileFields).mockRejectedValueOnce(new Error("bad"));
    await expect(finishOnboarding("u1", choices)).rejects.toThrow("bad");
    expect(db.user.updateMany).not.toHaveBeenCalled();
  });
});

describe("saveAbout", () => {
  it("hands the interests to the shared updater and confirms what the form covered", async () => {
    const about = { funFact: "a", outsideOfWork: "b", askMeAbout: ["c"] };
    await saveAbout("u1", about);
    expect(updateProfileFields).toHaveBeenCalledWith("u1", about, { allowNetId: false });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: {
        alumniConfirmedFields: {
          push: ["funFact", "outsideOfWork", "askMeAbout", "linkedinUrl", "personalSite", "birthday"],
        },
      },
    });
  });

  it("confirms dietary restrictions only when a restriction or None was chosen", async () => {
    const base = { funFact: "", outsideOfWork: "", askMeAbout: [] };
    const pushed = () => (db.user.update.mock.calls.at(-1)![0] as { data: { alumniConfirmedFields: { push: string[] } } }).data.alumniConfirmedFields.push;
    await saveAbout("u1", { ...base, dietaryRestrictions: "Vegan" });
    expect(pushed()).toContain("dietaryRestrictions");
    await saveAbout("u1", { ...base, dietaryRestrictions: "", dietaryNone: true });
    expect(pushed()).toContain("dietaryRestrictions");
    expect(updateProfileFields).toHaveBeenLastCalledWith("u1", { ...base, dietaryRestrictions: "", linkedinUrl: undefined }, { allowNetId: false });
    await saveAbout("u1", { ...base, dietaryRestrictions: "" });
    expect(pushed()).not.toContain("dietaryRestrictions");
  });

  it("clears an earlier None when the form comes back with nothing picked", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["funFact", "dietaryRestrictions"] } as never);
    await saveAbout("u1", { funFact: "", outsideOfWork: "", askMeAbout: [], dietaryRestrictions: "" });
    expect(db.user.update).toHaveBeenLastCalledWith({
      where: { id: "u1" },
      data: { alumniConfirmedFields: { set: ["funFact"] } },
    });
  });

  it("keeps the diet confirmation when the save leaves diet out entirely", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["dietaryRestrictions"] } as never);
    await saveAbout("u1", { funFact: "", outsideOfWork: "", askMeAbout: [] });
    const sets = db.user.update.mock.calls.filter((c) => "set" in ((c[0] as { data: { alumniConfirmedFields: object } }).data.alumniConfirmedFields));
    expect(sets).toHaveLength(0);
  });

  it("normalizes a LinkedIn link and expands a bare handle", async () => {
    await saveAbout("u1", { funFact: "", outsideOfWork: "", askMeAbout: [], linkedinUrl: "linkedin.com/in/ada" });
    expect(vi.mocked(updateProfileFields).mock.calls[0]![1]).toMatchObject({ linkedinUrl: "https://www.linkedin.com/in/ada/" });
    await saveAbout("u1", { funFact: "", outsideOfWork: "", askMeAbout: [], linkedinUrl: "emmayu" });
    expect(vi.mocked(updateProfileFields).mock.calls[1]![1]).toMatchObject({ linkedinUrl: "https://www.linkedin.com/in/emmayu/" });
  });

  it("rejects a link that is not a LinkedIn profile and saves nothing", async () => {
    await expect(
      saveAbout("u1", { funFact: "", outsideOfWork: "", askMeAbout: [], linkedinUrl: "https://example.com/ada" }),
    ).rejects.toMatchObject({ status: 400 });
    expect(updateProfileFields).not.toHaveBeenCalled();
  });
});

describe("saveJob", () => {
  const base = { position: "Designer", company: "Spotify", current: true };

  it("rejects a missing role or company and an overlong one", async () => {
    await expect(saveJob("u1", { ...base, position: " " })).rejects.toMatchObject({ status: 400 });
    await expect(saveJob("u1", { ...base, company: "" })).rejects.toMatchObject({ status: 400 });
    await expect(saveJob("u1", { ...base, company: "x".repeat(121) })).rejects.toMatchObject({ status: 400 });
    expect(db.workExperience.create).not.toHaveBeenCalled();
  });

  it("adds a current job with no start date, however it was typed", async () => {
    await saveJob("u1", base);
    expect(db.workExperience.create).toHaveBeenCalledWith({
      data: { userId: "u1", company: "Spotify", position: "Designer", location: null, startDate: null, endDate: null },
    });
  });

  it("stores a past job's end year only, with no start", async () => {
    await saveJob("u1", { ...base, current: false, endYear: "2023" });
    expect(db.workExperience.create).toHaveBeenCalledWith({
      data: {
        userId: "u1",
        company: "Spotify",
        position: "Designer",
        location: null,
        startDate: null,
        endDate: new Date(Date.UTC(2023, 0, 1)),
      },
    });
  });

  it("needs a four digit year to add a past job", async () => {
    await expect(saveJob("u1", { ...base, current: false })).rejects.toMatchObject({ status: 400 });
    await expect(saveJob("u1", { ...base, current: false, endYear: "23" })).rejects.toMatchObject({ status: 400 });
    await expect(saveJob("u1", { ...base, current: false, startYear: "2024", endYear: "2023" })).rejects.toMatchObject({
      status: 400,
    });
  });

  it("keeps an existing month when the year did not change, and scopes the edit to the owner", async () => {
    db.workExperience.findFirst.mockResolvedValue({
      startDate: new Date(Date.UTC(2021, 5, 1)),
      endDate: new Date(Date.UTC(2023, 8, 1)),
    } as never);
    await saveJob("u1", { ...base, id: "w2", current: false, startYear: "2021", endYear: "2023" });
    expect(db.workExperience.updateMany).toHaveBeenCalledWith({
      where: { id: "w2", userId: "u1" },
      data: expect.objectContaining({
        startDate: new Date(Date.UTC(2021, 5, 1)),
        endDate: new Date(Date.UTC(2023, 8, 1)),
      }),
    });
  });

  it("refuses to edit a job that is not the member's", async () => {
    db.workExperience.findFirst.mockResolvedValue(null);
    await expect(saveJob("u1", { ...base, id: "other" })).rejects.toMatchObject({ status: 400 });
    expect(db.workExperience.updateMany).not.toHaveBeenCalled();
  });

  it("saves the same row from Tim's slot as from the form", async () => {
    await saveWorkSlot("u1", { slot: "before", id: "", position: "Designer", company: "Spotify", year: "2023" });
    await saveJob("u1", { ...base, current: false, endYear: "2023" });
    expect(db.workExperience.create.mock.calls[0]).toEqual(db.workExperience.create.mock.calls[1]);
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
    openToMentoring: false,
    openToSpeaking: true,
    alumniConfirmedFields: ["dietaryRestrictions"],
    workExperiences: [
      { id: "w1", company: "Spotify", position: "Product designer", location: "New York", startDate: null, endDate: null },
      { id: "w2", company: "Etsy", position: "Design intern", location: null, startDate: null, endDate: new Date(Date.UTC(2023, 7, 1)) },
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
      jobs: [
        expect.objectContaining({ id: "w1", current: true, startYear: null, endYear: null }),
        expect.objectContaining({ id: "w2", current: false, startYear: null, endYear: 2023 }),
      ],
      dietaryConfirmed: true,
      nameTag: { name: "Ada Lovelace '24", subtitle: "Product designer, Spotify" },
      worthALook: {
        connect: { title: "Alumni in New York", detail: "31 nearby on Map" },
        peers: { detail: "4 people who also worked on Habitat Map", to: "/community?project=p1" },
      },
    });
  });

  it("loads the same worth-a-look counts alone for Tim's wrap-up, with no alum block in the data", async () => {
    expect(await loadWorthALook("u1")).toEqual({
      connect: { title: "Alumni in New York", detail: "31 nearby on Map" },
      peers: { detail: "4 people who also worked on Habitat Map", to: "/community?project=p1" },
    });
    db.user.count.mockResolvedValueOnce(31).mockResolvedValueOnce(4);
    expect(await loadOnboarding("u1")).not.toHaveProperty("blockId");
  });

  it("counts people on the named project only, not on every project", async () => {
    db.user.count.mockReset();
    db.user.count.mockResolvedValue(3 as never);
    db.user.findUniqueOrThrow.mockResolvedValue({
      ...user,
      projectAssignments: [
        { project: { id: "p2", name: "Hood AR" }, term: { id: "t2", sortKey: 2 }, domain: { displayName: "Design" } },
        { project: { id: "p1", name: "Habitat Map" }, term: { id: "t1", sortKey: 1 }, domain: { displayName: "Development" } },
      ],
    } as never);
    await loadOnboarding("u1");
    expect(db.user.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ projectAssignments: { some: { projectId: "p1" } } }),
    });
  });

  it("keeps the city title and nearby count when the alum has a city", async () => {
    expect((await loadOnboarding("u1")).worthALook.connect).toEqual({ title: "Alumni in New York", detail: "31 nearby on Map" });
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

  it("starts every open-to choice off until the alum has answered it, whatever the columns say", async () => {
    expect((await loadOnboarding("u1")).openTo).toEqual({
      coffeeChats: false,
      resumeReviews: false,
      mentoring: false,
      speaking: false,
    });
  });

  it("reads resume reviews as on when either of the two columns is on", async () => {
    db.user.findUniqueOrThrow.mockResolvedValue({ ...user, alumniConfirmedFields: ["openTo"] } as never);
    expect((await loadOnboarding("u1")).openTo).toEqual({
      coffeeChats: true,
      resumeReviews: true,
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
    expect(data.worthALook.connect).toEqual({ title: "Alumni on the Map", detail: "See where DALI alumni live now" });
    expect(data.worthALook.peers).toEqual({ detail: "Find people who worked on the same projects", to: "/community" });
    expect(data.jobs).toEqual([]);
    expect(data.nameTag.subtitle).toBeNull();
  });
});

describe("profile saves", () => {
  it("saves the class year with the majors and minors lists and confirms them", async () => {
    await saveStudy("u1", { classYear: "2024", majors: ["CS"], minors: [] });
    expect(updateProfileFields).toHaveBeenCalledWith(
      "u1",
      { classYear: "2024", majors: ["CS"], minors: [] },
      { allowNetId: false },
    );
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { alumniConfirmedFields: { push: ["classYear", "majors", "minors"] } },
    });
  });

  it("passes the picked city through to the shared location save and confirms it", async () => {
    await saveBasedIn("u1", { currentLocation: "Brooklyn, New York", currentLocationGeonameId: "5110302" });
    expect(updateProfileFields).toHaveBeenCalledWith(
      "u1",
      { currentLocation: "Brooklyn, New York", currentLocationGeonameId: "5110302" },
      { allowNetId: false },
    );
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { alumniConfirmedFields: { push: ["currentLocation"] } },
    });
  });

  it("does not confirm a based in typed as plain text with no city picked", async () => {
    await saveBasedIn("u1", { currentLocation: "Brooklyn", currentLocationGeonameId: "" });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("confirms the details Continue shows, and the city only when it has a geoname", async () => {
    db.user.findUniqueOrThrow.mockResolvedValue({ currentLocationGeonameId: null } as never);
    await confirmDetails("u1");
    const pushed = (db.user.update.mock.calls[0]![0].data as { alumniConfirmedFields: { push: string[] } }).alumniConfirmedFields.push;
    expect(pushed).toEqual(["classYear", "majors", "minors", "hometown", "work", "pastWork", "history"]);
    db.user.update.mockClear();
    db.user.findUniqueOrThrow.mockResolvedValue({ currentLocationGeonameId: 5 } as never);
    await confirmDetails("u1");
    expect((db.user.update.mock.calls[0]![0].data as { alumniConfirmedFields: { push: string[] } }).alumniConfirmedFields.push).toContain("currentLocation");
  });

  it("saves links, birthday and dietary with the about step", async () => {
    const about = {
      funFact: "",
      outsideOfWork: "",
      askMeAbout: [],
      linkedinUrl: "https://linkedin.com/in/ada",
      personalSite: "",
      birthday: "2001-06-05",
      dietaryRestrictions: "Vegetarian, Vegan",
    };
    await saveAbout("u1", about);
    expect(updateProfileFields).toHaveBeenCalledWith(
      "u1",
      { ...about, linkedinUrl: "https://www.linkedin.com/in/ada/" },
      { allowNetId: false },
    );
  });
});
