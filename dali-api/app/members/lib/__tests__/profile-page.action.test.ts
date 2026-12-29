import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectToPortalUnlessLabMember: vi.fn().mockResolvedValue(null),
  isImpersonating: vi.fn(),
}));
vi.mock("~/lib/roles", () => ({
  getUserRoles: vi.fn().mockResolvedValue({}),
  isAdmin: vi.fn(),
  isCore: vi.fn(),
  currentTerm: vi.fn(async () => ({ id: "t1", code: "26S" })),
}));
vi.mock("~/education/lib/ce-credits.server", () => ({ remindMemberCe: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/wallet/lib/wallet-token.server", () => ({ rotateWalletSecret: vi.fn() }));
vi.mock("~/wallet/lib/wallet-apns.server", () => ({ pushWalletPassUpdate: vi.fn() }));
vi.mock("~/lib/geocode.server", () => ({ geocodePlace: vi.fn() }));
vi.mock("~/members/lib/coffee-chat.server", () => ({ sendCoffeeChatInvite: vi.fn(), loadRequestsBetween: vi.fn() }));
vi.mock("~/members/lib/legacy-roles.server", () => ({
  loadRolesView: vi.fn(),
  saveOverallRoles: vi.fn(),
  setLegacyRole: vi.fn(),
  unsetLegacyRole: vi.fn(),
}));
vi.mock("~/members/lib/alumni-history.server", () => ({ reportHistoryCorrection: vi.fn() }));
vi.mock("~/admin/lib/eligibility.server", () => ({
  applyEligibilityWithNotify: vi.fn(),
  isLeveledDomain: vi.fn(),
  NOT_A_LEVELED_DOMAIN: "That domain doesn't have levels.",
  removeEligibility: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { getUserRoles, isAdmin, isCore } from "~/lib/roles";
import { saveOverallRoles, setLegacyRole, unsetLegacyRole } from "~/members/lib/legacy-roles.server";
import { reportHistoryCorrection } from "~/members/lib/alumni-history.server";
import { remindMemberCe } from "~/education/lib/ce-credits.server";
import { rotateWalletSecret } from "~/wallet/lib/wallet-token.server";
import { pushWalletPassUpdate } from "~/wallet/lib/wallet-apns.server";
import { geocodePlace } from "~/lib/geocode.server";
import { sendCoffeeChatInvite } from "~/members/lib/coffee-chat.server";
import { isLeveledDomain, applyEligibilityWithNotify, removeEligibility } from "~/admin/lib/eligibility.server";
import { runProfileAction } from "~/members/lib/profile-page.server";

const db = prisma as any;
const ME = "u-me";
const OTHER = "u-other";

async function run(
  fields: Record<string, string>,
  { sub = ME, targetId = ME }: { sub?: string; targetId?: string } = {},
) {
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub } } as never);
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return runProfileAction({
    request: new Request(`http://localhost/members/${targetId}`, { method: "POST", body }),
    targetId,
  });
}

const profile = (o: Record<string, string> = {}) => ({ firstName: "Ada", lastName: "Lovelace", ...o });
const written = () => db.user.update.mock.calls[0][0].data;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isLeveledDomain).mockResolvedValue(true);
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  vi.mocked(isAdmin).mockResolvedValue(false);
  vi.mocked(isCore).mockResolvedValue(false);
  db.user.findUnique.mockResolvedValue({ currentLocation: null });
  db.user.update.mockResolvedValue({});
  db.workExperience.updateMany.mockResolvedValue({ count: 1 });
  db.workExperience.deleteMany.mockResolvedValue({ count: 1 });
  db.workExperience.create.mockResolvedValue({});
});

describe("who may edit a profile", () => {
  it("refuses a peer's profile edit, photo, experience save and delete", async () => {
    expect(await run(profile(), { targetId: OTHER })).toEqual({ error: "You don't have permission to edit this member." });
    expect(await run({ intent: "update-photo", photoUrl: "http://x/p.png" }, { targetId: OTHER })).toEqual({
      error: "You don't have permission to edit this member.",
    });
    expect(await run({ intent: "save-experience", company: "A", position: "B", startMonth: "2020-01" }, { targetId: OTHER })).toEqual({
      error: "You don't have permission to edit this member.",
    });
    expect(await run({ intent: "delete-experience", experienceId: "e1" }, { targetId: OTHER })).toEqual({
      error: "You don't have permission to edit this member.",
    });
    expect(db.user.update).not.toHaveBeenCalled();
    expect(db.workExperience.create).not.toHaveBeenCalled();
    expect(db.workExperience.deleteMany).not.toHaveBeenCalled();
  });

  it("lets an admin edit someone else's profile fields and photo", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    vi.mocked(isCore).mockResolvedValue(true);
    await run(profile(), { targetId: OTHER });
    expect(db.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: OTHER } }));
    db.user.update.mockClear();
    await run({ intent: "update-photo", photoUrl: "http://x/p.png" }, { targetId: OTHER });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: OTHER }, data: { photoUrl: "http://x/p.png" } });
  });

  it("lets an admin add, edit and remove someone else's work experience", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    expect(await run({ intent: "save-experience", company: "A", position: "B", startMonth: "2020-01" }, { targetId: OTHER })).toBeNull();
    expect(db.workExperience.create.mock.calls[0][0].data).toMatchObject({ userId: OTHER });
    expect(await run({ intent: "delete-experience", experienceId: "e1" }, { targetId: OTHER })).toBeNull();
    expect(db.workExperience.deleteMany).toHaveBeenCalledWith({ where: { id: "e1", userId: OTHER } });
  });

  it("refuses a Core member (non-admin) editing someone else's work experience", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await run({ intent: "save-experience", company: "A", position: "B", startMonth: "2020-01" }, { targetId: OTHER })).toEqual({
      error: "You don't have permission to edit this member.",
    });
    expect(db.workExperience.create).not.toHaveBeenCalled();
  });

  it("does not let Core (non-admin) edit profile fields", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await run(profile(), { targetId: OTHER })).toEqual({ error: "You don't have permission to edit this member." });
  });
});

describe("profile field save", () => {
  it("saves comma-separated majors and minors as lists", async () => {
    await run(profile({ majors: "Computer Science, Studio Art", minors: "Economics" }));
    expect(written()).toMatchObject({
      majors: ["Computer Science", "Studio Art"],
      major: "Computer Science, Studio Art",
      minors: ["Economics"],
    });
  });

  it("rejects a fifth major with the study message", async () => {
    expect(await run(profile({ majors: "a, b, c, d, e" }))).toEqual({
      error: "Add up to 4 majors or minors, 60 characters each.",
    });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("requires a first and last name", async () => {
    expect(await run({ firstName: " ", lastName: "Lovelace" })).toEqual({ error: "First and last name are required." });
    expect(await run({ firstName: "Ada", lastName: "" })).toEqual({ error: "First and last name are required." });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("trims text, stores blanks as null, lowercases the NetID and normalises the handle", async () => {
    await run(
      profile({
        pronouns: "  she/her ",
        major: "",
        netId: " F00ADA ",
        handle: " Ada_L ",
        personalEmail: " ada@example.edu ",
      }),
    );
    expect(written()).toMatchObject({
      firstName: "Ada",
      lastName: "Lovelace",
      pronouns: "she/her",
      major: null,
      netId: "f00ada",
      handle: "ada_l",
      personalEmail: "ada@example.edu",
      classYear: null,
      birthday: null,
    });
  });

  it("clears an empty NetID and handle to null", async () => {
    await run(profile({ netId: "", handle: "   " }));
    expect(written()).toMatchObject({ netId: null, handle: null });
  });

  it("rejects a personal email without @", async () => {
    expect(await run(profile({ personalEmail: "ada.example.edu" }))).toEqual({ error: "Use a personal email you'll keep after Dartmouth, like name@gmail.com." });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("rejects an unknown timezone and accepts an IANA one", async () => {
    expect(await run(profile({ timeZone: "Mars/Olympus" }))).toEqual({
      error: "That timezone isn't a recognized IANA zone.",
    });
    await run(profile({ timeZone: "America/New_York" }));
    expect(written().timeZone).toBe("America/New_York");
  });

  it.each(["abc", "1899", "2101", "2026.5"])("rejects class year %s", async (classYear) => {
    expect(await run(profile({ classYear }))).toEqual({ error: "Class year must be a 4-digit year." });
  });

  it("stores a valid class year as a number", async () => {
    await run(profile({ classYear: "2028" }));
    expect(written().classYear).toBe(2028);
  });

  it("anchors the birthday at UTC midnight and rejects garbage", async () => {
    await run(profile({ birthday: "1815-12-10" }));
    expect((written().birthday as Date).toISOString()).toBe("1815-12-10T00:00:00.000Z");
    vi.clearAllMocks();
    expect(await run(profile({ birthday: "not-a-date" }))).toEqual({ error: "Birthday must be a valid date." });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("redirects back to the member's page after a save", async () => {
    const self = (await run(profile())) as Response;
    expect(self.headers.get("Location")).toBe(`/members/${ME}`);
  });
});

describe("Community map pin", () => {
  it("geocodes only when the location text changed", async () => {
    db.user.findUnique.mockResolvedValue({ currentLocation: "Hanover, NH" });
    await run(profile({ currentLocation: "Hanover, NH" }));
    expect(geocodePlace).not.toHaveBeenCalled();
    expect(written()).not.toHaveProperty("currentLocationLat");
  });

  it("stores the new coordinates when the location changed", async () => {
    vi.mocked(geocodePlace).mockResolvedValue({ lat: 43.7, lng: -72.3 } as never);
    await run(profile({ currentLocation: "Hanover, NH" }));
    expect(geocodePlace).toHaveBeenCalledWith("Hanover, NH");
    expect(written()).toMatchObject({ currentLocationLat: 43.7, currentLocationLng: -72.3 });
  });

  it("clears the pin when the location is removed, without geocoding", async () => {
    db.user.findUnique.mockResolvedValue({ currentLocation: "Hanover, NH" });
    await run(profile({ currentLocation: "" }));
    expect(geocodePlace).not.toHaveBeenCalled();
    expect(written()).toMatchObject({ currentLocation: null, currentLocationLat: null, currentLocationLng: null });
  });
});

describe("unique-constraint failures", () => {
  it("names a taken handle", async () => {
    db.user.update.mockRejectedValue({ code: "P2002", meta: { target: ["handle"] } });
    expect(await run(profile({ handle: "ada" }))).toEqual({ error: "That handle is already taken. Pick another." });
  });

  it("names a taken handle when the pg adapter reports only the constraint index", async () => {
    db.user.update.mockRejectedValue({
      code: "P2002",
      meta: { modelName: "User", driverAdapterError: { cause: { constraint: { index: "User_handle_key" } } } },
    });
    expect(await run(profile({ handle: "ada" }))).toEqual({ error: "That handle is already taken. Pick another." });
  });

  it("does not blame the NetID for a unique violation it can't place", async () => {
    db.user.update.mockRejectedValue({ code: "P2002", meta: {} });
    expect(await run(profile({ personalEmail: "ada@example.edu" }))).toEqual({
      error: "One of these values is already on another account.",
    });
  });

  it("names a taken NetID", async () => {
    db.user.update.mockRejectedValue({ code: "P2002", meta: { target: "User_netId_key" } });
    expect(await run(profile({ netId: "f00ada" }))).toEqual({
      error: "That NetID is already on another account. Contact ops to merge or correct the duplicate.",
    });
  });

  it("rethrows anything else", async () => {
    db.user.update.mockRejectedValue(new Error("db down"));
    await expect(run(profile())).rejects.toThrow("db down");
  });
});

describe("photo", () => {
  it("lets the member set their photo and clears it when blank", async () => {
    await run({ intent: "update-photo", photoUrl: " http://x/p.png " });
    await run({ intent: "update-photo", photoUrl: "  " });
    expect(db.user.update.mock.calls.map((c: any) => c[0].data)).toEqual([
      { photoUrl: "http://x/p.png" },
      { photoUrl: null },
    ]);
  });
});

describe("work experience", () => {
  const exp = (o: Record<string, string> = {}) => ({
    intent: "save-experience",
    company: "Analytical Engines",
    position: "Programmer",
    startMonth: "2020-04",
    ...o,
  });

  it("creates a new experience owned by the profile", async () => {
    await run(exp());
    expect(db.workExperience.create.mock.calls[0][0].data).toMatchObject({
      userId: ME,
      company: "Analytical Engines",
      position: "Programmer",
      endDate: null,
    });
  });

  it("scopes an edit to the profile's owner so another profile's id is a no-op", async () => {
    await run(exp({ experienceId: "e1" }));
    expect(db.workExperience.updateMany.mock.calls[0][0].where).toEqual({ id: "e1", userId: ME });
    expect(db.workExperience.create).not.toHaveBeenCalled();
  });

  it("returns the validation error and writes nothing", async () => {
    expect(await run(exp({ company: "" }))).toEqual({ error: "Company and position are required." });
    expect(await run(exp({ startMonth: "2020-04", endMonth: "2019-01" }))).toEqual({
      error: "The end can't be before the start.",
    });
    expect(db.workExperience.create).not.toHaveBeenCalled();
  });

  it("deletes only the profile owner's experience", async () => {
    await run({ intent: "delete-experience", experienceId: "e1" });
    expect(db.workExperience.deleteMany).toHaveBeenCalledWith({ where: { id: "e1", userId: ME } });
  });
});

describe("Core-only eligibility intents", () => {
  it.each([
    ["add-eligibility", { domainId: "d1", level: "P1" }],
    ["set-eligibility-level", { domainId: "d1", level: "P1" }],
    ["remove-eligibility", { eligibilityId: "el1" }],
  ])("%s is refused for a non-Core member (even on their own profile)", async (intent, extra) => {
    const res = (await run({ intent, ...extra })) as { error: string };
    expect(res.error).toMatch(/don't have permission/);
    expect(applyEligibilityWithNotify).not.toHaveBeenCalled();
    expect(removeEligibility).not.toHaveBeenCalled();
  });

  it.each([
    ["add-eligibility", { domainId: "d1", level: "P1" }],
    ["set-eligibility-level", { domainId: "d1", level: "P2" }],
    ["remove-eligibility", { eligibilityId: "el1" }],
  ])("%s is refused on your own profile, even for Core", async (intent, extra) => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isAdmin).mockResolvedValue(true);
    expect(await run({ intent, ...extra })).toEqual({ error: "Your roles are changed by Core, not from your own profile." });
    expect(applyEligibilityWithNotify).not.toHaveBeenCalled();
    expect(removeEligibility).not.toHaveBeenCalled();
  });

  it("lets Core assign a domain level, attributed to the actor", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await run({ intent: "add-eligibility", domainId: "d1", level: "P1" }, { sub: "core-1", targetId: OTHER })).toBeNull();
    expect(applyEligibilityWithNotify).toHaveBeenCalledWith({
      userId: OTHER,
      domainId: "d1",
      level: "P1",
      actorId: "core-1",
      request: expect.any(Request),
    });
  });

  it.each(["add-eligibility", "set-eligibility-level"])("refuses %s on a system domain like Core", async (intent) => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(isLeveledDomain).mockResolvedValue(false);
    expect(await run({ intent, domainId: "domain_core_system", level: "P3" }, { targetId: OTHER })).toEqual({
      error: "That domain doesn't have levels.",
    });
    expect(applyEligibilityWithNotify).not.toHaveBeenCalled();
  });

  it("asks for a domain and a valid level", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await run({ intent: "add-eligibility", domainId: "", level: "P1" }, { targetId: OTHER })).toEqual({
      error: "Pick a domain and a level.",
    });
    expect(await run({ intent: "add-eligibility", domainId: "d1", level: "nonsense" }, { targetId: OTHER })).toEqual({
      error: "Pick a domain and a level.",
    });
    expect(applyEligibilityWithNotify).not.toHaveBeenCalled();
  });

  it("lets Core remove an eligibility from this profile only, and requires its id", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await run({ intent: "remove-eligibility", eligibilityId: "" }, { targetId: OTHER })).toEqual({
      error: "Missing eligibility id.",
    });
    expect(await run({ intent: "remove-eligibility", eligibilityId: "el1" }, { targetId: OTHER })).toBeNull();
    expect(removeEligibility).toHaveBeenCalledWith({ id: "el1", userId: OTHER, actorId: "u-me", request: expect.any(Request) });
  });
});

describe("wallet pass revocation", () => {
  it("lets a member reset their own pass and nudges their devices", async () => {
    const res = (await run({ intent: "revoke-wallet-pass" })) as Response;
    expect(rotateWalletSecret).toHaveBeenCalledWith(ME, { actorId: ME, request: expect.any(Request) });
    expect(pushWalletPassUpdate).toHaveBeenCalledWith(ME);
    expect(res.headers.get("Location")).toBe(`/members/${ME}`);
  });

  it("lets Core revoke someone else's pass", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await run({ intent: "revoke-wallet-pass" }, { sub: "core-1", targetId: OTHER });
    expect(rotateWalletSecret).toHaveBeenCalledWith(OTHER, { actorId: "core-1", request: expect.any(Request) });
  });

  it("refuses a peer revoking someone else's pass", async () => {
    const res = await run({ intent: "revoke-wallet-pass" }, { targetId: OTHER });
    expect(res).toEqual({ error: "You don't have permission to reset this member's pass." });
    expect(rotateWalletSecret).not.toHaveBeenCalled();
  });
});

describe("alumni details", () => {
  const details = {
    intent: "update-alumni-details",
    funFact: "Biked every road",
    outsideOfWork: "Climbing",
    labGreeting: "Hey! Good to see you",
    askMeAbout: '["Grad school"," Startups "]',
    coffeeChats: "on",
    resumeReviews: "on",
    speaking: "on",
  };

  it("saves interests and the open-to toggles, with resume reviews setting both columns", async () => {
    await run(details);
    const writes = db.user.update.mock.calls.map((c: any) => c[0].data);
    expect(writes).toContainEqual({
      funFact: "Biked every road",
      outsideOfWork: "Climbing",
      labGreeting: "Hey! Good to see you",
      askMeAbout: ["Grad school", "Startups"],
    });
    expect(writes).toContainEqual({
      openToCoffeeChats: true,
      openToResumeReviews: true,
      openToPortfolioReviews: true,
      openToMentoring: false,
      openToSpeaking: true,
    });
  });

  it("does not touch the other profile fields", async () => {
    await run(details);
    for (const call of db.user.update.mock.calls) {
      expect(Object.keys(call[0].data)).not.toContain("firstName");
      expect(Object.keys(call[0].data)).not.toContain("hometown");
    }
  });

  it("returns the validation message and writes nothing when the topics are too long", async () => {
    const result = await run({ ...details, askMeAbout: JSON.stringify(["x".repeat(41)]) });
    expect(result).toEqual({ error: "Pick up to 10 topics, 40 characters each." });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("is refused for someone else's profile", async () => {
    const result = await run(details, { targetId: OTHER });
    expect(result).toEqual({ error: "You don't have permission to edit this member." });
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

describe("coffee chats", () => {
  it("sends a coffee chat or resume review invite as the viewer", async () => {
    vi.mocked(sendCoffeeChatInvite).mockResolvedValue(null as never);
    await run({ intent: "coffee-chat" }, { targetId: OTHER });
    await run({ intent: "resume-review" }, { targetId: OTHER });
    expect(vi.mocked(sendCoffeeChatInvite).mock.calls).toEqual([
      [ME, OTHER],
      [ME, OTHER, "ResumeReview"],
    ]);
  });
});

describe("nudge-ce", () => {
  it("lets Core nudge a member about this term's CE credit", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await run({ intent: "nudge-ce" }, { targetId: OTHER })).toEqual({ nudged: true });
    expect(remindMemberCe).toHaveBeenCalledWith({ userId: OTHER, termId: "t1", termCode: "26S", actorId: ME });
  });

  it("refuses anyone who isn't Core", async () => {
    expect(await run({ intent: "nudge-ce" }, { targetId: OTHER })).toEqual({ error: "Only Core can send a nudge." });
    expect(remindMemberCe).not.toHaveBeenCalled();
  });

  it("refuses a nudge on your own profile, even for Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await run({ intent: "nudge-ce" })).toEqual({ error: "You can't nudge yourself." });
    expect(remindMemberCe).not.toHaveBeenCalled();
  });
});

describe("an alum's roles on their own profile", () => {
  beforeEach(() => {
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never);
  });

  it("saves the overall roles, sets and unsets a project's role, and reports a correction", async () => {
    expect(await run({ intent: "save-roles", domainIds: '["d1","d2"]' })).toEqual({ ok: true });
    expect(saveOverallRoles).toHaveBeenCalledWith(ME, ["d1", "d2"]);
    await run({ intent: "set-role", projectId: "p1", domainId: "d1" });
    expect(setLegacyRole).toHaveBeenCalledWith(ME, "p1", "d1");
    await run({ intent: "set-role", projectId: "p1", domainId: "" });
    expect(unsetLegacyRole).toHaveBeenCalledWith(ME, "p1");
    await run({ intent: "report-history", note: "Also on Rauner" });
    expect(reportHistoryCorrection).toHaveBeenCalledWith(ME, "Also on Rauner");
  });

  it("refuses an empty correction note", async () => {
    expect(await run({ intent: "report-history", note: "  " })).toEqual({ error: "The note is empty." });
    expect(reportHistoryCorrection).not.toHaveBeenCalled();
  });

  it("refuses someone else's roles, even for an admin, and non-alumni", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    expect(await run({ intent: "save-roles", domainIds: "[]" }, { targetId: OTHER })).toEqual({
      error: "Only alumni can change their own roles.",
    });
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
    expect(await run({ intent: "set-role", projectId: "p1", domainId: "d1" })).toEqual({
      error: "Only alumni can change their own roles.",
    });
    expect(saveOverallRoles).not.toHaveBeenCalled();
    expect(setLegacyRole).not.toHaveBeenCalled();
  });
});
