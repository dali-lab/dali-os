import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", async (orig) => ({
  ...(await orig<typeof import("~/lib/login-next")>()),
  redirectToLogin: vi.fn(() => new Response(null, { status: 302 })),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: vi.fn() }));
vi.mock("~/alumni/lib/alumni-onboarding.server", () => ({
  loadOnboarding: vi.fn(),
  loadOnboardingProgress: vi.fn(),
  advanceOnboardingStep: vi.fn(),
  choosePath: vi.fn(),
  backToStart: vi.fn(),
  finishOnboarding: vi.fn(),
  saveAbout: vi.fn(),
  saveBasedIn: vi.fn(),
  saveHometown: vi.fn(),
  saveStudy: vi.fn(),
  saveJob: vi.fn(),
  removeJob: vi.fn(),
  confirmDetails: vi.fn(),
}));
vi.mock("~/alumni/lib/alumni-game.server", () => ({ confirmQuestFields: vi.fn() }));
vi.mock("~/members/lib/profile-page.server", () => ({ importExperiences: vi.fn() }));
vi.mock("~/members/lib/alumni-history.server", () => ({ reportHistoryCorrection: vi.fn() }));
vi.mock("~/members/lib/legacy-roles.server", () => ({
  setLegacyRole: vi.fn(),
  unsetLegacyRole: vi.fn(),
  saveOverallRoles: vi.fn(),
}));
vi.mock("~/members/lib/contact-email.server", () => ({
  listContactEmailOptions: vi.fn(),
  runContactEmailIntent: vi.fn(),
}));
vi.mock("~/members/lib/profile-update.server", async () => {
  const { BadRequestError, ConflictError } = await import("~/lib/http-error");
  class ProfileValidationError extends BadRequestError {
    constructor(
      public field: string,
      message: string,
    ) {
      super(message);
    }
  }
  class ProfileConflictError extends ConflictError {
    constructor(
      public field: string,
      message: string,
    ) {
      super(message);
    }
  }
  return { ProfileValidationError, ProfileConflictError };
});
vi.mock("~/components/alumni-onboarding/AlumniOnboarding", () => ({ AlumniOnboarding: () => null }));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { getUserRoles } from "~/lib/roles";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { BadRequestError } from "~/lib/http-error";
import { listContactEmailOptions, runContactEmailIntent } from "~/members/lib/contact-email.server";
import {
  advanceOnboardingStep,
  backToStart,
  choosePath,
  finishOnboarding,
  loadOnboarding,
  loadOnboardingProgress,
  saveAbout,
  saveBasedIn,
  saveHometown,
  saveStudy,
  saveJob,
  removeJob,
  confirmDetails,
} from "~/alumni/lib/alumni-onboarding.server";
import { saveOverallRoles, setLegacyRole, unsetLegacyRole } from "~/members/lib/legacy-roles.server";
import { confirmQuestFields } from "~/alumni/lib/alumni-game.server";
import { importExperiences } from "~/members/lib/profile-page.server";
import { reportHistoryCorrection } from "~/members/lib/alumni-history.server";
import { ProfileValidationError } from "~/members/lib/profile-update.server";
import { action, loader } from "../alumni.onboarding";

const request = () => new Request("https://os.example/alumni/onboarding");
const runLoader = (url = "https://os.example/alumni/onboarding") =>
  loader({ request: new Request(url) } as never) as Promise<Response | Record<string, unknown>>;

const post = (fields: Record<string, string>) =>
  action({
    request: new Request("https://os.example/alumni/onboarding", {
      method: "POST",
      body: new URLSearchParams(fields),
    }),
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(readOnlyRoles).mockResolvedValue({ hasAlumniView: true } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never);
  vi.mocked(loadOnboarding).mockResolvedValue({ firstName: "Ada" } as never);
  vi.mocked(listContactEmailOptions).mockResolvedValue({ options: [], preselected: null, pending: null });
  vi.mocked(runContactEmailIntent).mockResolvedValue(null);
  vi.mocked(loadOnboardingProgress).mockResolvedValue({ step: null, labAnswered: 0, labTotal: 18 });
});

describe("loader", () => {
  it("sends a signed-out visitor to login", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    const res = (await runLoader()) as Response;
    expect(res.status).toBe(302);
    expect(loadOnboarding).not.toHaveBeenCalled();
  });

  it("redirects anyone who is not an alumnus", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ hasAlumniView: false } as never);
    const res = (await runLoader()) as Response;
    expect(res.headers.get("Location")).toBe("/");
    expect(loadOnboarding).not.toHaveBeenCalled();
  });

  it("returns the profile data with the contact email options", async () => {
    const contactEmail = { options: [{ address: "ada@example.com", proven: true, current: true }], preselected: "ada@example.com", pending: null };
    vi.mocked(listContactEmailOptions).mockResolvedValue(contactEmail);
    expect(await runLoader()).toEqual({ firstName: "Ada", contactEmail, step: null, labAnswered: 0, labTotal: 18, hasAvatar: false, next: null });
    expect(listContactEmailOptions).toHaveBeenCalledWith("u1");
  });

  it("leaves the student @dartmouth.edu address out of the email choices", async () => {
    vi.mocked(listContactEmailOptions).mockResolvedValue({
      options: [
        { address: "ada@example.com", proven: false, current: false },
        { address: "ada.lovelace@dali.dartmouth.edu", proven: false, current: false },
        { address: "ada.lovelace.22@dartmouth.edu", proven: true, current: true },
      ],
      preselected: "ada.lovelace.22@dartmouth.edu",
      pending: null,
    });
    const { contactEmail } = (await runLoader()) as { contactEmail: { options: { address: string }[]; preselected: string | null } };
    expect(contactEmail.options.map((o) => o.address)).toEqual(["ada@example.com", "ada.lovelace@dali.dartmouth.edu"]);
    expect(contactEmail.preselected).toBeNull();
  });

  it("falls back to the current address when the newest proven one is a student address", async () => {
    vi.mocked(listContactEmailOptions).mockResolvedValue({
      options: [
        { address: "ada@gmail.com", proven: true, current: true },
        { address: "ada.lovelace.22@dartmouth.edu", proven: true, current: false },
      ],
      preselected: "ada.lovelace.22@dartmouth.edu",
      pending: null,
    });
    const { contactEmail } = (await runLoader()) as { contactEmail: { preselected: string | null } };
    expect(contactEmail.preselected).toBe("ada@gmail.com");
  });

  it("returns the saved step and lab progress so the screens can seed from them", async () => {
    vi.mocked(loadOnboardingProgress).mockResolvedValue({ step: "about", labAnswered: 7, labTotal: 18 });
    expect(await runLoader()).toMatchObject({ step: "about", labAnswered: 7, labTotal: 18 });
  });

  it("says whether an avatar exists so the lab card can skip the avatar maker", async () => {
    vi.mocked(prisma.pixelAvatar.findUnique).mockResolvedValue({ userId: "u1" } as never);
    expect(await runLoader()).toMatchObject({ hasAvatar: true });
  });

  it("passes a safe next through and drops an unsafe one", async () => {
    expect(await runLoader("https://os.example/alumni/onboarding?next=%2Fprojects")).toMatchObject({ next: "/projects" });
    expect(await runLoader("https://os.example/alumni/onboarding?next=%2F%2Fevil.example")).toMatchObject({ next: null });
    expect(await runLoader("https://os.example/alumni/onboarding?next=https%3A%2F%2Fevil.example")).toMatchObject({ next: null });
  });
});

describe("action", () => {
  it("rejects a signed-out request and a non-alumnus", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect((await post({ intent: "finish" })).status).toBe(401);

    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
    expect((await post({ intent: "finish" })).status).toBe(403);
    expect(finishOnboarding).not.toHaveBeenCalled();
  });

  it("hands the contact email intents to the shared handler and returns its reply", async () => {
    vi.mocked(runContactEmailIntent).mockResolvedValue({ ok: true, status: "code_sent", address: "ada@example.com" });
    const res = await post({ intent: "choose-contact-email", address: "ada@example.com" });
    expect(await res.json()).toEqual({ ok: true, status: "code_sent", address: "ada@example.com" });
    expect(runContactEmailIntent).toHaveBeenCalledWith("choose-contact-email", expect.any(FormData), "u1", expect.any(Request));

    vi.mocked(runContactEmailIntent).mockResolvedValue({ error: "That code didn't match." });
    const bad = await post({ intent: "confirm-contact-email", address: "ada@example.com", code: "1" });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "That code didn't match." });
    expect(finishOnboarding).not.toHaveBeenCalled();
  });

  it("advances to details when the email is switched or unchanged, and holds at email on code_sent", async () => {
    vi.mocked(runContactEmailIntent).mockResolvedValue({ ok: true, status: "code_sent", address: "ada@example.com" });
    await post({ intent: "choose-contact-email", address: "ada@example.com" });
    expect(advanceOnboardingStep).not.toHaveBeenCalled();

    vi.mocked(runContactEmailIntent).mockResolvedValue({ ok: true, status: "unchanged" });
    await post({ intent: "choose-contact-email", address: "ada@example.com" });
    expect(advanceOnboardingStep).toHaveBeenLastCalledWith("u1", "details");

    vi.mocked(advanceOnboardingStep).mockClear();
    vi.mocked(runContactEmailIntent).mockResolvedValue({ ok: true, status: "switched" });
    await post({ intent: "confirm-contact-email", address: "ada@example.com", code: "123456" });
    expect(advanceOnboardingStep).toHaveBeenCalledWith("u1", "details");
  });

  it("does not advance when the email intent fails", async () => {
    vi.mocked(runContactEmailIntent).mockResolvedValue({ error: "That code didn't match." });
    await post({ intent: "confirm-contact-email", address: "a@b.co", code: "1" });
    expect(advanceOnboardingStep).not.toHaveBeenCalled();
  });

  it("records the path chosen on Two ways in and rejects anything else", async () => {
    await post({ intent: "choose-path", path: "form" });
    expect(choosePath).toHaveBeenLastCalledWith("u1", "form");
    await post({ intent: "choose-path", path: "lab" });
    expect(choosePath).toHaveBeenLastCalledWith("u1", "lab");
    expect((await post({ intent: "choose-path", path: "other" })).status).toBe(400);
    expect(choosePath).toHaveBeenCalledTimes(2);
  });

  it("clears the saved step on back-to-start", async () => {
    await post({ intent: "back-to-start" });
    expect(backToStart).toHaveBeenCalledWith("u1");
  });

  it("advance saves step 1 as reached, and save-about saves step 2 only on success", async () => {
    await post({ intent: "advance" });
    expect(confirmDetails).toHaveBeenCalledWith("u1");
    expect(advanceOnboardingStep).toHaveBeenLastCalledWith("u1", "about");
    vi.mocked(advanceOnboardingStep).mockClear();

    await post({ intent: "save-about" });
    expect(advanceOnboardingStep).toHaveBeenCalledWith("u1", "openTo");

    vi.mocked(advanceOnboardingStep).mockClear();
    vi.mocked(saveAbout).mockRejectedValue(new ProfileValidationError("askMeAbout", "Pick up to 10 topics."));
    await post({ intent: "save-about" });
    expect(advanceOnboardingStep).not.toHaveBeenCalled();
  });

  it("finish never touches the saved step", async () => {
    await post({ intent: "finish" });
    expect(advanceOnboardingStep).not.toHaveBeenCalled();
    expect(backToStart).not.toHaveBeenCalled();
  });

  it("rejects a student @dartmouth.edu address on the email step before the shared path runs", async () => {
    const res = await post({ intent: "choose-contact-email", address: "ada.22@dartmouth.edu" });
    expect(res.status).toBe(400);
    expect(runContactEmailIntent).not.toHaveBeenCalled();
  });

  it("rejects an unknown intent", async () => {
    expect((await post({ intent: "nope" })).status).toBe(400);
  });

  it("saves the class year with majors and minors parsed from JSON, and hometown", async () => {
    await post({ intent: "save-class", classYear: "2024", majors: '["CS","Studio Art"]', minors: "[]" });
    expect(saveStudy).toHaveBeenCalledWith("u1", { classYear: "2024", majors: ["CS", "Studio Art"], minors: [] });
    await post({ intent: "save-hometown", hometown: "Portland" });
    expect(saveHometown).toHaveBeenCalledWith("u1", "Portland");
  });

  it("saves based in with the picked city id", async () => {
    await post({ intent: "save-based-in", currentLocation: "Brooklyn, New York", currentLocationGeonameId: "5110302" });
    expect(saveBasedIn).toHaveBeenCalledWith("u1", {
      currentLocation: "Brooklyn, New York",
      currentLocationGeonameId: "5110302",
    });
  });

  it("sends a history report to Core and refuses an empty one", async () => {
    const res = await post({ intent: "report-history", note: "Also on Rauner Archive in 24W" });
    expect(await res.json()).toEqual({ ok: true });
    expect(reportHistoryCorrection).toHaveBeenCalledWith("u1", "Also on Rauner Archive in 24W");
    const empty = await post({ intent: "report-history", note: "   " });
    expect(empty.status).toBe(400);
    expect(reportHistoryCorrection).toHaveBeenCalledTimes(1);
  });

  it("saves a job with its years and a current flag", async () => {
    const res = await post({
      intent: "save-work",
      id: "w1",
      position: "Intern",
      company: "Etsy",
      location: "Brooklyn",
      endYear: "2023",
    });
    expect(await res.json()).toEqual({ ok: true });
    expect(saveJob).toHaveBeenCalledWith("u1", {
      id: "w1",
      position: "Intern",
      company: "Etsy",
      location: "Brooklyn",
      current: false,
      startYear: "",
      endYear: "2023",
    });
    await post({ intent: "save-work", position: "Designer", company: "Spotify", current: "on" });
    expect(saveJob).toHaveBeenLastCalledWith("u1", expect.objectContaining({ id: undefined, current: true }));
  });

  it("removes a job scoped to the signed-in alum", async () => {
    await post({ intent: "remove-work", id: "w1" });
    expect(removeJob).toHaveBeenCalledWith("u1", "w1");
  });

  it("saves the overall roles, and unsets a project's role when the pick is empty", async () => {
    await post({ intent: "save-roles", domainIds: '["d1","d2"]' });
    expect(saveOverallRoles).toHaveBeenCalledWith("u1", ["d1", "d2"]);
    await post({ intent: "set-role", projectId: "p1", domainId: "" });
    expect(unsetLegacyRole).toHaveBeenCalledWith("u1", "p1");
    expect(setLegacyRole).not.toHaveBeenCalled();
  });

  it("imports the checked jobs for the signed-in alum only", async () => {
    vi.mocked(importExperiences).mockResolvedValue({ imported: 2 });
    const res = await post({ intent: "import-experiences", jobs: "[]" });
    expect(await res.json()).toEqual({ imported: 2 });
    expect(vi.mocked(importExperiences).mock.calls[0]![1]).toBe("u1");
    expect(vi.mocked(importExperiences).mock.calls[0]![2]).toBe("u1");
  });

  it("saves interests with the topic list parsed from JSON", async () => {
    await post({ intent: "save-about", funFact: "f", outsideOfWork: "o", askMeAbout: '["Grad school","Startups"]' });
    expect(saveAbout).toHaveBeenCalledWith("u1", {
      funFact: "f",
      outsideOfWork: "o",
      askMeAbout: ["Grad school", "Startups"],
      linkedinUrl: "",
      personalSite: "",
      birthday: "",
      dietaryRestrictions: "",
      dietaryNone: false,
    });
    await post({
      intent: "save-about",
      askMeAbout: "garbage",
      linkedinUrl: "https://linkedin.com/in/ada",
      birthday: "2001-06-05",
      dietaryRestrictions: "Vegetarian",
    });
    expect(saveAbout).toHaveBeenLastCalledWith("u1", {
      funFact: "",
      outsideOfWork: "",
      askMeAbout: [],
      linkedinUrl: "https://linkedin.com/in/ada",
      personalSite: "",
      birthday: "2001-06-05",
      dietaryRestrictions: "Vegetarian",
      dietaryNone: false,
    });
    await post({ intent: "save-about", dietaryNone: "on" });
    expect(saveAbout).toHaveBeenLastCalledWith("u1", expect.objectContaining({ dietaryNone: true }));
  });

  it("finishes with only the switched-on tiles true", async () => {
    const res = await post({ intent: "finish", coffeeChats: "on", resumeReviews: "on", speaking: "on" });
    expect(await res.json()).toEqual({ ok: true });
    expect(finishOnboarding).toHaveBeenCalledWith("u1", {
      coffeeChats: true,
      resumeReviews: true,
      mentoring: false,
      speaking: true,
    });
  });

  it("ignores a partnerReferrals value sent with finish", async () => {
    await post({ intent: "finish", partnerReferrals: "on" });
    expect(vi.mocked(finishOnboarding).mock.calls.at(-1)![1]).not.toHaveProperty("partnerReferrals");
  });

  it("saves a role for a project that has none on record", async () => {
    const res = await post({ intent: "set-role", projectId: "p1", domainId: "d1" });
    expect(res.status).toBe(200);
    expect(setLegacyRole).toHaveBeenCalledWith("u1", "p1", "d1");
  });

  it("rejects a role that is not an option with a 400", async () => {
    vi.mocked(setLegacyRole).mockRejectedValue(new BadRequestError("Pick one of the listed roles."));
    const res = await post({ intent: "set-role", projectId: "p1", domainId: "domain_legacy" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Pick one of the listed roles." });
  });

  it("keeps set-role away from anyone who is not an alumnus", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
    expect((await post({ intent: "set-role", projectId: "p1", domainId: "d1" })).status).toBe(403);
    expect(setLegacyRole).not.toHaveBeenCalled();
  });

  it("turns validation failures into a 400 with the message", async () => {
    vi.mocked(saveAbout).mockRejectedValue(new ProfileValidationError("askMeAbout", "Pick up to 10 topics."));
    const res = await post({ intent: "save-about" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Pick up to 10 topics." });

    vi.mocked(saveJob).mockRejectedValue(new BadRequestError("Add a role and a company."));
    const work = await post({ intent: "save-work" });
    expect(work.status).toBe(400);
    expect(await work.json()).toEqual({ error: "Add a role and a company." });
  });

  it("lets unexpected errors through", async () => {
    vi.mocked(finishOnboarding).mockRejectedValue(new Error("db down"));
    await expect(post({ intent: "finish" })).rejects.toThrow("db down");
  });
});
