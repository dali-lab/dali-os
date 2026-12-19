import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/ai.server", () => ({
  isAiEnabled: vi.fn(() => false),
  generateShortText: vi.fn(),
  stripJsonFences: (text: string) => text.trim(),
}));
vi.mock("~/lib/ai-quota.server", () => ({ claimAiQuota: vi.fn() }));
vi.mock("~/members/lib/contact-email.server", () => ({ chooseContactEmail: vi.fn(), confirmContactEmail: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(async () => ({ hasAlumniView: true })) }));
vi.mock("~/members/lib/legacy-roles.server", () => ({
  listLegacyProjects: vi.fn(),
  listRoleOptions: vi.fn(),
  setLegacyRole: vi.fn(),
  loadRolesRound: vi.fn(async () => null),
  saveOverallRoles: vi.fn(),
  skipRole: vi.fn(),
  HISTORY_REVIEWED: "history-reviewed",
}));
vi.mock("~/members/lib/alumni-history.server", () => ({ reportHistoryCorrection: vi.fn() }));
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
  return { updateProfileFields: vi.fn(), ProfileValidationError, ProfileConflictError };
});

import { mockedPrisma } from "~/test-utils/prisma";
import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isAiEnabled, generateShortText } from "~/lib/ai.server";
import { claimAiQuota } from "~/lib/ai-quota.server";
import { chooseContactEmail, confirmContactEmail } from "~/members/lib/contact-email.server";
import {
  listLegacyProjects,
  listRoleOptions,
  loadRolesRound,
  saveOverallRoles,
  setLegacyRole,
  skipRole,
} from "~/members/lib/legacy-roles.server";
import { BadRequestError } from "~/lib/http-error";
import { reportHistoryCorrection } from "~/members/lib/alumni-history.server";
import {
  updateProfileFields,
  ProfileValidationError,
} from "~/members/lib/profile-update.server";
import { MEMBER_WRAP_UP, TIM_WRAP_UP, questFieldsFor } from "~/alumni/lib/quest";
const ALUMNI = questFieldsFor(false);

import { action } from "../api.alumni-game.quest";

const db = mockedPrisma();

const post = (body: unknown) =>
  action({
    request: new Request("https://os.example/api/alumni-game/quest", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
  } as never) as Promise<Response>;

const emptyUser = {
  firstName: "Ada",
  lastName: "Lovelace",
  daliEmail: "ada@dali.dartmouth.edu",
  dartmouthEmail: null,
  personalEmail: null,
  preferredEmail: null,
  classYear: null,
  currentLocation: null,
  hometown: null,
  birthday: null,
  majors: [] as string[],
  minors: [] as string[],
  askMeAbout: [] as string[],
  funFact: null,
  outsideOfWork: null,
  dietaryRestrictions: null,
  linkedinUrl: null,
  personalSite: null,
};

const fullUser = {
  ...emptyUser,
  personalEmail: "ada@example.com",
  classYear: 2019,
  currentLocation: "Brooklyn, New York, United States",
  hometown: "Austin",
  birthday: new Date("2001-06-05T00:00:00Z"),
  majors: ["Computer Science"],
  minors: ["Studio Art"],
  askMeAbout: ["Grad school"],
  funFact: "Builds analog synths",
  outsideOfWork: "Climbing",
  dietaryRestrictions: "Vegetarian",
  linkedinUrl: "https://linkedin.com/in/x",
  personalSite: "https://x.dev",
};

const ALL_CONFIRMED = ALUMNI.map((f) => f.key) as string[];

function mockState(user: object, confirmed: string[], workCount = 0, skipped: string[] = []) {
  db.user.findUniqueOrThrow.mockResolvedValue({ ...user, alumniConfirmedFields: confirmed } as never);
  db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: confirmed } as never);
  db.workExperience.findMany.mockResolvedValue(
    Array.from({ length: workCount }, () => ({ company: "Acme", position: "Dev", startDate: null, endDate: null })) as never,
  );
  db.pixelAvatar.findUnique.mockResolvedValue({ userId: "u1", confirmedFields: confirmed, skippedFields: skipped, rewardedFields: [] } as never);
  db.workExperience.count.mockResolvedValue(workCount as never);
  db.projectAssignment.findMany.mockResolvedValue([] as never);
  db.coreAssignment.findMany.mockResolvedValue([] as never);
  db.domainLeadAssignment.findMany.mockResolvedValue([] as never);
}

function aiReply(json: string) {
  vi.mocked(isAiEnabled).mockReturnValue(true);
  vi.mocked(claimAiQuota).mockResolvedValue({ ok: true, day: "2026-11-15", used: 1 } as never);
  vi.mocked(generateShortText).mockResolvedValue({
    text: json,
    inputTokens: 10,
    outputTokens: 20,
    stopReason: "end_turn",
  } as never);
  db.aiUsage.update.mockResolvedValue({} as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.user.updateMany.mockResolvedValue({ count: 1 } as never);
  vi.mocked(isAiEnabled).mockReturnValue(false);
  vi.mocked(requireLabMemberSession).mockResolvedValue({
    ok: true,
    auth: { user: { sub: "u1", firstName: "Ada" } },
  } as never);
  mockState(emptyUser, []);
  db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 } as never);
  db.workExperience.create.mockResolvedValue({} as never);
  db.user.update.mockResolvedValue({} as never);
  db.alumniChatMessage.createMany.mockResolvedValue({ count: 2 } as never);
  vi.mocked(updateProfileFields).mockResolvedValue({ updated: {} });
  vi.mocked(listLegacyProjects).mockResolvedValue([]);
  vi.mocked(loadRolesRound).mockResolvedValue(null);
  vi.mocked(listRoleOptions).mockResolvedValue([
    { id: "d1", label: "Design" },
    { id: "d2", label: "Development" },
  ]);
});

describe("POST /api/alumni-game/quest", () => {
  it("rejects a caller without a member session", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({
      ok: false,
      response: new Response("no", { status: 403 }),
    } as never);
    const res = await post({ intent: "accept" });
    expect(res.status).toBe(403);
  });

  it("keeps the alumni email and resume steps away from a Core member, admin or student", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never);
    for (const body of [{ intent: "confirm-email", address: "a@b.com", code: "123456" }, { intent: "import-jobs", jobs: [{}] }]) {
      const res = await post(body);
      expect(res.status).toBe(403);
    }
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
    expect(db.user.updateMany).not.toHaveBeenCalled();
    vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never);
  });

  it("adds the jobs Tim read from a resume without a start date and counts both work questions answered", async () => {
    const res = await post({
      intent: "import-jobs",
      jobs: [{ company: "Google", position: "Designer", startMonth: "", endMonth: "" }],
    });
    expect(res.status).toBe(200);
    expect(db.workExperience.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ userId: "u1", company: "Google", position: "Designer", startDate: null, endDate: null })],
    });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { alumniConfirmedFields: { push: ["work", "pastWork"] } },
    });
  });

  it("refuses an empty or malformed resume import", async () => {
    expect((await post({ intent: "import-jobs", jobs: [] })).status).toBe(400);
    expect((await post({ intent: "import-jobs", jobs: [{ company: "", position: "" }] })).status).toBe(400);
  });

  it("rejects an unknown intent", async () => {
    const res = await post({ intent: "cheat" });
    expect(res.status).toBe(400);
  });

  describe("accept", () => {
    it("requires an avatar before the quest can start", async () => {
      db.pixelAvatar.findUnique.mockResolvedValue(null as never);
      const res = await post({ intent: "accept" });
      expect(res.status).toBe(400);
      expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
    });

    it("stamps questAcceptedAt and asks the name confirm with the name on file", async () => {
      const res = await post({ intent: "accept" });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.percent).toBe(0);
      expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({
        where: { userId: "u1", questAcceptedAt: null },
        data: { questAcceptedAt: expect.any(Date) },
      });
      expect(body.messages).toHaveLength(2);
      expect(body.messages[1].text).toContain("Ada Lovelace");
      expect(db.alumniChatMessage.createMany).toHaveBeenCalledWith({
        data: body.messages.map((m: { from: string; text: string }) => ({
          userId: "u1",
          from: m.from,
          text: m.text,
        })),
      });
    });
  });

  describe("a current member", () => {
    beforeEach(() => vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: false } as never));
    afterEach(() => vi.mocked(getUserRoles).mockResolvedValue({ hasAlumniView: true } as never));

    it("starts with a member greeting and asks the first blank, skipping the name already on file", async () => {
      mockState(emptyUser, []);
      const body = await (await post({ intent: "accept" })).json();
      expect(body.messages[0].text).not.toContain("catching up");
      expect(body.messages[1].text).toBe("what are your pronouns?");
      expect(body.profile.name).toBe("Ada Lovelace");
      expect("email" in body.profile).toBe(false);
    });

    it("refuses an answer to an alumni-only question", async () => {
      mockState(emptyUser, []);
      const res = await post({ intent: "answer", field: "openTo", value: "coffee chats" });
      expect(res.status).toBe(400);
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("saves a member field like pronouns to the profile", async () => {
      mockState(emptyUser, []);
      const res = await post({ intent: "answer", field: "pronouns", value: "she/her" });
      expect(res.status).toBe(200);
      expect(updateProfileFields).toHaveBeenCalledWith("u1", { pronouns: "she/her" }, { allowNetId: false });
      expect((await res.json()).savedField).toBe("pronouns");
    });

    it("says they're good to go once the last blank is filled", async () => {
      const full = {
        ...emptyUser, pronouns: "she/her", classYear: 2027, currentLocation: "Hanover", hometown: "Austin", birthday: new Date("2004-06-05"),
        majors: ["CS"], minors: ["Art"], dietaryRestrictions: "none", linkedinUrl: "https://linkedin.com/in/ada",
        githubUsername: "ada", phoneNumber: "6035550100", labGreeting: "hi!",
      };
      mockState(full, []);
      vi.mocked(updateProfileFields).mockImplementation(async () => {
        mockState({ ...full, personalSite: "https://ada.dev" }, []);
        return undefined as never;
      });
      const body = await (await post({ intent: "answer", field: "personalSite", value: "https://ada.dev" })).json();
      expect(body.percent).toBe(100);
      expect(body.say).toBe(MEMBER_WRAP_UP);
    });
  });

  describe("answer", () => {
    it("rejects a field that is not part of the quest", async () => {
      const res = await post({ intent: "answer", field: "walletPassSecret", value: "x" });
      expect(res.status).toBe(400);
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("rejects an empty answer", async () => {
      const res = await post({ intent: "answer", field: "majors", value: "   " });
      expect(res.status).toBe(400);
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("writes a list answer through the shared profile updater", async () => {
      const res = await post({ intent: "answer", field: "majors", value: "  CS  " });
      expect(res.status).toBe(200);
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        { majors: ["CS"] },
        { allowNetId: false },
      );
      const body = await res.json();
      expect(body.savedField).toBe("majors");
      expect(Object.keys(body.profile).sort()).toEqual(
        ALUMNI.map((f) => f.key).sort(),
      );
    });

    it("saves a lab greeting, trimmed to fit", async () => {
      const res = await post({ intent: "answer", field: "labGreeting", value: "hi ".repeat(60) });
      expect(res.status).toBe(200);
      const saved = vi.mocked(updateProfileFields).mock.calls[0][1] as { labGreeting: string };
      expect(saved.labGreeting.length).toBeLessThanOrEqual(140);
      expect((await res.json()).savedField).toBe("labGreeting");
    });

    it("surfaces a validation error as the chat reply", async () => {
      vi.mocked(updateProfileFields).mockRejectedValue(
        new ProfileValidationError("classYear", "Class year must be a 4-digit year."),
      );
      const res = await post({ intent: "answer", field: "classYear", value: "1999" });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Class year must be a 4-digit year.");
    });

    it("confirms the name on a yes without rewriting it", async () => {
      const res = await post({ intent: "answer", field: "name", value: "yep!" });
      const body = await res.json();
      expect(body.savedField).toBe("name");
      expect(updateProfileFields).not.toHaveBeenCalled();
      expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { alumniConfirmedFields: { push: ["name"] } } });
    });

    it("saves a corrected name as first and last", async () => {
      await post({ intent: "answer", field: "name", value: "Ada King Lovelace" });
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        { firstName: "Ada", lastName: "King Lovelace" },
        { allowNetId: false },
      );
    });

    it("probes instead of saving when a name answer has no full name", async () => {
      const res = await post({ intent: "answer", field: "name", value: "hmm" });
      const body = await res.json();
      expect(body.savedField).toBeNull();
      expect(updateProfileFields).not.toHaveBeenCalled();
      expect(body.say).toContain("full name");
    });

    it("starts verification for a new outside address and never writes personalEmail", async () => {
      vi.mocked(chooseContactEmail).mockResolvedValue({ status: "code_sent" });
      const res = await post({ intent: "answer", field: "email", value: "use Ada@New.com please" });
      const body = await res.json();
      expect(chooseContactEmail).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", address: "ada@new.com" }));
      expect(body.savedField).toBeNull();
      expect(body.awaitingCode).toBe("ada@new.com");
      expect(body.say).toContain("ada@new.com");
      expect(body.say).toContain("type the 6 digits");
      expect(body.say).not.toContain("Settings");
      expect(db.user.update).not.toHaveBeenCalled();
    });

    it("saves the preference once an outside address is already proven", async () => {
      vi.mocked(chooseContactEmail).mockResolvedValue({ status: "switched" });
      const res = await post({ intent: "answer", field: "email", value: "ada@new.com" });
      expect((await res.json()).savedField).toBe("email");
      expect(chooseContactEmail).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", address: "ada@new.com" }));
    });

    it("refuses an address that belongs to another account without a server error", async () => {
      vi.mocked(chooseContactEmail).mockRejectedValue(new BadRequestError("That email is on another DALI OS account. Ask DALI staff to merge them."));
      const res = await post({ intent: "answer", field: "email", value: "grace@example.com" });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("another DALI OS account");
      expect(db.user.update).not.toHaveBeenCalled();
    });

    it("sends an address of their own through the same contact email path", async () => {
      vi.mocked(chooseContactEmail).mockResolvedValue({ status: "unchanged" });
      const res = await post({
        intent: "answer",
        field: "email",
        value: "ada@dali.dartmouth.edu works",
      });
      const body = await res.json();
      expect(body.savedField).toBe("email");
      expect(chooseContactEmail).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "u1", address: "ada@dali.dartmouth.edu" }),
      );
    });

    it("rejects a student @dartmouth.edu address without calling the contact email path", async () => {
      const res = await post({ intent: "answer", field: "email", value: "ada@dartmouth.edu" });
      expect(res.status).toBe(400);
      expect(chooseContactEmail).not.toHaveBeenCalled();
    });

    it("probes when an email answer contains no address or confirmation", async () => {
      const res = await post({ intent: "answer", field: "email", value: "the blue one" });
      const body = await res.json();
      expect(body.savedField).toBeNull();
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("keeps the current address on a yes by sending it through the contact email path", async () => {
      vi.mocked(chooseContactEmail).mockResolvedValue({ status: "unchanged" });
      db.user.findUnique.mockImplementation((async (args: { select?: Record<string, boolean> }) =>
        args.select?.email ? { email: "ada@example.com" } : { alumniConfirmedFields: [] }) as never);
      const res = await post({ intent: "answer", field: "email", value: "yes" });
      const body = await res.json();
      expect(chooseContactEmail).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", address: "ada@example.com" }));
      expect(body.savedField).toBe("email");
    });

    it("re-asks on a yes when the current address is a student one", async () => {
      db.user.findUnique.mockImplementation((async (args: { select?: Record<string, boolean> }) =>
        args.select?.email ? { email: "ada.lovelace.22@dartmouth.edu" } : { alumniConfirmedFields: [] }) as never);
      const res = await post({ intent: "answer", field: "email", value: "yes" });
      const body = await res.json();
      expect(chooseContactEmail).not.toHaveBeenCalled();
      expect(body.savedField).toBeNull();
      expect(body.say).toContain("paste the address");
      expect(db.user.update).not.toHaveBeenCalled();
    });

    it("writes nothing when the current job is typed again", async () => {
      db.workExperience.findMany.mockResolvedValue([
        { id: "w1", company: "Google", position: "Designer", startDate: null, endDate: null },
      ] as never);
      const res = await post({ intent: "answer", field: "work", value: "designer at google" });
      expect((await res.json()).savedField).toBe("work");
      expect(db.workExperience.create).not.toHaveBeenCalled();
      expect(db.workExperience.updateMany).not.toHaveBeenCalled();
    });

    it("replaces the current job on record instead of adding a second current job", async () => {
      (db as unknown as { $transaction: unknown }).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
      db.workExperience.findMany.mockResolvedValue([
        { id: "w1", company: "Acme", position: "Dev", startDate: null, endDate: null },
      ] as never);
      db.workExperience.findFirst.mockResolvedValue({ startDate: null, endDate: null } as never);
      db.workExperience.updateMany.mockResolvedValue({ count: 1 } as never);
      await post({ intent: "answer", field: "work", value: "designer at Google" });
      expect(db.workExperience.create).not.toHaveBeenCalled();
      expect(db.workExperience.updateMany).toHaveBeenCalledWith({
        where: { id: "w1", userId: "u1" },
        data: { position: "designer", company: "Google", location: null, startDate: null, endDate: null },
      });
    });

    it("writes nothing when the same job before is typed again", async () => {
      db.workExperience.findMany.mockResolvedValue([
        { id: "w2", company: "Etsy", position: "Design intern", startDate: null, endDate: new Date(Date.UTC(2023, 0, 1)) },
      ] as never);
      const res = await post({ intent: "answer", field: "pastWork", value: "design intern at Etsy, 2023" });
      expect((await res.json()).savedField).toBe("pastWork");
      expect(db.workExperience.create).not.toHaveBeenCalled();
    });

    it("creates a work experience row from 'role at company'", async () => {
      const res = await post({ intent: "answer", field: "work", value: "designer at Google" });
      const body = await res.json();
      expect(body.savedField).toBe("work");
      expect(db.workExperience.create).toHaveBeenCalledWith({
        data: {
          userId: "u1",
          company: "Google",
          position: "designer",
          location: null,
          startDate: null,
          endDate: null,
        },
      });
    });

    it("confirms work without a row when they're between jobs", async () => {
      const res = await post({ intent: "answer", field: "work", value: "between jobs right now" });
      const body = await res.json();
      expect(body.savedField).toBe("work");
      expect(db.workExperience.create).not.toHaveBeenCalled();
    });

    it("confirms the DALI history on a yes without storing a note", async () => {
      const res = await post({ intent: "answer", field: "history", value: "looks right to me" });
      const body = await res.json();
      expect(body.savedField).toBe("history");
      expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { alumniConfirmedFields: { push: ["history"] } } });
      expect(reportHistoryCorrection).not.toHaveBeenCalled();
    });

    it("sends a history correction to Core, flags it, and still confirms", async () => {
      const res = await post({
        intent: "answer",
        field: "history",
        value: "I was never on the kiosk project",
      });
      const body = await res.json();
      expect(body.savedField).toBe("history");
      expect(reportHistoryCorrection).toHaveBeenCalledWith("u1", "I was never on the kiosk project");
      expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { alumniConfirmedFields: { push: ["history"] } } });
      expect(body.say).toContain("flagged");
    });

    it("sends the model's history note to Core when it reports a correction", async () => {
      aiReply(
        '{"field":"history","value":"confirmed","work":null,"openTo":null,"note":"missing the robotics project","reply":"aah noted, I flagged that for the team!"}',
      );
      const res = await post({ intent: "answer", field: "history", value: "the robotics one is missing" });
      const body = await res.json();
      expect(body.savedField).toBe("history");
      expect(reportHistoryCorrection).toHaveBeenCalledWith("u1", "missing the robotics project");
    });

    it("saves a parsed birthday as YYYY-MM-DD through the profile updater", async () => {
      const res = await post({ intent: "answer", field: "birthday", value: "June 5, 2001" });
      const body = await res.json();
      expect(body.savedField).toBe("birthday");
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        { birthday: "2001-06-05" },
        { allowNetId: false },
      );
    });

    it("probes instead of guessing a year or rolling over an impossible date", async () => {
      for (const value of ["june 5", "5", "February 31, 2001", "13/01/2001"]) {
        const res = await post({ intent: "answer", field: "birthday", value });
        expect((await res.json()).savedField).toBeNull();
      }
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("reads a day-first birthday and ordinal days", async () => {
      await post({ intent: "answer", field: "birthday", value: "5 June 2001" });
      await post({ intent: "answer", field: "birthday", value: "june 5th 2001" });
      expect(vi.mocked(updateProfileFields).mock.calls.map((c) => c[1])).toEqual([
        { birthday: "2001-06-05" },
        { birthday: "2001-06-05" },
      ]);
    });

    it("probes instead of saving an unparseable birthday", async () => {
      const res = await post({ intent: "answer", field: "birthday", value: "in the summer sometime" });
      const body = await res.json();
      expect(body.savedField).toBeNull();
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("sets the open-to toggles from the named reviews", async () => {
      const res = await post({
        intent: "answer",
        field: "openTo",
        value: "coffee chats and portfolio reviews!",
      });
      const body = await res.json();
      expect(body.savedField).toBe("openTo");
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        {
          openTo: {
            coffeeChats: true,
            resumeReviews: true,
            portfolioReviews: true,
            mentoring: false,
            speaking: false,
          },
        },
        { allowNetId: false },
      );
    });

    it("turns every toggle off on a clear no", async () => {
      await post({ intent: "answer", field: "openTo", value: "none for now" });
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        {
          openTo: {
            coffeeChats: false,
            resumeReviews: false,
            portfolioReviews: false,
            mentoring: false,
            speaking: false,
          },
        },
        { allowNetId: false },
      );
    });

    it("reads mentoring and speaking from the answer, and never a partner referral", async () => {
      await post({ intent: "answer", field: "openTo", value: "happy to mentor and give a talk" });
      expect(vi.mocked(updateProfileFields).mock.calls[0][1]).toEqual({
        openTo: {
          coffeeChats: false,
          resumeReviews: false,
          portfolioReviews: false,
          mentoring: true,
          speaking: true,
        },
      });
    });

    it("splits an ask me about answer into topics", async () => {
      const res = await post({ intent: "answer", field: "askMeAbout", value: "grad school, moving to NYC; startups" });
      expect((await res.json()).savedField).toBe("askMeAbout");
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        { askMeAbout: ["grad school", "moving to NYC", "startups"] },
        { allowNetId: false },
      );
    });

    it("saves the job before that with the year they left", async () => {
      const res = await post({ intent: "answer", field: "pastWork", value: "design intern at Etsy, 2023" });
      expect((await res.json()).savedField).toBe("pastWork");
      const left = new Date(Date.UTC(2023, 0, 1));
      expect(db.workExperience.create).toHaveBeenCalledWith({
        data: { userId: "u1", company: "Etsy", position: "design intern", location: null, startDate: null, endDate: left },
      });
      expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { alumniConfirmedFields: { push: ["pastWork"] } } });
    });

    it("probes for the year instead of saving the job before that without one", async () => {
      const res = await post({ intent: "answer", field: "pastWork", value: "design intern at Etsy" });
      expect((await res.json()).savedField).toBeNull();
      expect(db.workExperience.create).not.toHaveBeenCalled();
    });

    it("marks onboarding done when the last answer leaves nothing to ask", async () => {
      const skipped = ALUMNI.map((f) => f.key).filter((k) => k !== "hometown" && k !== "name" && k !== "email");
      mockState(emptyUser, ["name", "email"], 0, skipped);
      await post({ intent: "answer", field: "hometown", value: "Austin" });
      expect(db.user.updateMany).not.toHaveBeenCalled();
      vi.mocked(updateProfileFields).mockImplementation(async () => {
        mockState({ ...emptyUser, hometown: "Austin" }, ["name", "email", "hometown"], 0, skipped);
        return { updated: {} };
      });
      const res = await post({ intent: "answer", field: "hometown", value: "Austin" });
      expect(db.user.updateMany).toHaveBeenCalledWith({
        where: { id: "u1", alumniOnboardedAt: null },
        data: { alumniOnboardedAt: expect.any(Date) },
      });
      expect(((await res.json()) as { say: string }).say).toBe(TIM_WRAP_UP);
    });

    it("ignores a skipped list sent by the client", async () => {
      mockState(emptyUser, ["name", "email"]);
      await post({ intent: "answer", field: "hometown", value: "Austin", skipped: ALUMNI.map((f) => f.key) });
      expect(db.user.updateMany).not.toHaveBeenCalled();
    });

    it("stamps questCompletedAt once every field is filled", async () => {
      mockState(fullUser, ALL_CONFIRMED, 1);
      const res = await post({ intent: "answer", field: "personalSite", value: "https://x.dev" });
      const body = await res.json();
      expect(body.percent).toBe(100);
      expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({
        where: { userId: "u1", questCompletedAt: null },
        data: { questCompletedAt: expect.any(Date), coins: { increment: 25 } },
      });
      expect(db.user.updateMany).toHaveBeenCalledWith({
        where: { id: "u1", alumniOnboardedAt: null },
        data: { alumniOnboardedAt: expect.any(Date) },
      });
    });

    it("does not stamp completion while fields remain empty", async () => {
      const res = await post({ intent: "answer", field: "majors", value: "CS" });
      expect((await res.json()).percent).toBe(0);
      expect(db.user.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: "u1", questCompletedAt: null } }),
      );
    });

    it("composes a scripted reply and stores the exchange when AI is off", async () => {
      const res = await post({ intent: "answer", field: "majors", value: "CS" });
      const body = await res.json();
      expect(body.say).toContain("aah interesting!");
      expect(body.savedField).toBe("majors");
      expect(generateShortText).not.toHaveBeenCalled();
      expect(db.alumniChatMessage.createMany).toHaveBeenCalledWith({
        data: [
          { userId: "u1", from: "you", text: "CS" },
          { userId: "u1", from: "tim", text: body.say },
        ],
      });
    });

    it("uses the model's reply and saves the field it chose, including corrections", async () => {
      aiReply(
        '{"field":"hometown","value":"Austin","work":null,"openTo":null,"reply":"aah austin! and what did you major in?"}',
      );
      const res = await post({
        intent: "answer",
        field: "majors",
        value: "actually my hometown is Austin",
        history: [{ from: "you", text: "hi" }],
      });
      const body = await res.json();
      expect(body.say).toBe("aah austin! and what did you major in?");
      expect(body.savedField).toBe("hometown");
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        { hometown: "Austin" },
        { allowNetId: false },
      );
      expect(generateShortText).toHaveBeenCalledWith(
        expect.objectContaining({ task: "alumniChat" }),
      );
    });

    it("re-asks instead of confirming when the model says yes to the email with no usable address", async () => {
      aiReply('{"field":"email","value":"confirmed","work":null,"openTo":null,"reply":"perfect, got it!!"}');
      const res = await post({ intent: "answer", field: "email", value: "yes" });
      const body = await res.json();
      expect(body.savedField).toBeNull();
      expect(body.say).not.toBe("perfect, got it!!");
      expect(chooseContactEmail).not.toHaveBeenCalled();
      expect(db.user.update).not.toHaveBeenCalled();
    });

    it("saves a typed city only when it is a real city, with its id", async () => {
      aiReply('{"field":"currentLocation","value":"Seattle","work":null,"openTo":null,"reply":"seattle!! nice"}');
      const res = await post({ intent: "answer", field: "majors", value: "actually i'm in seattle now" });
      expect((await res.json()).savedField).toBe("currentLocation");
      const [, patch] = vi.mocked(updateProfileFields).mock.calls[0];
      expect(patch).toMatchObject({ currentLocation: "Seattle" });
      expect(Number((patch as { currentLocationGeonameId: string }).currentLocationGeonameId)).toBeGreaterThan(0);
    });

    it("re-asks instead of saving a place that is not a city", async () => {
      aiReply('{"field":"currentLocation","value":"the moon base","work":null,"openTo":null,"reply":"love it, noted!"}');
      const res = await post({ intent: "answer", field: "currentLocation", value: "the moon base" });
      const body = await res.json();
      expect(body.savedField).toBeNull();
      expect(body.say).not.toBe("love it, noted!");
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("saves the model's work object as a work experience row", async () => {
      aiReply(
        '{"field":"work","value":null,"work":{"company":"Figma","position":"product designer"},"openTo":null,"reply":"aah figma, so cool!!"}',
      );
      const res = await post({
        intent: "answer",
        field: "work",
        value: "i've been doing product design over at figma",
      });
      const body = await res.json();
      expect(body.savedField).toBe("work");
      expect(db.workExperience.create).toHaveBeenCalledWith({
        data: {
          userId: "u1",
          company: "Figma",
          position: "product designer",
          location: null,
          startDate: null,
          endDate: null,
        },
      });
    });

    it("saves nothing when the model probes a weird answer, and Tim re-asks", async () => {
      aiReply(
        '{"field":null,"value":null,"work":null,"openTo":null,"reply":"haha the moon! but really, where are you based?"}',
      );
      const res = await post({ intent: "answer", field: "currentLocation", value: "the moon" });
      const body = await res.json();
      expect(body.say).toBe("haha the moon! but really, where are you based?");
      expect(body.savedField).toBeNull();
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("saves nothing when the model rejects a deflection like idk", async () => {
      aiReply(
        '{"field":null,"value":null,"work":null,"openTo":null,"reply":"haha all good!  you can hit skip, but I would love a fun fact!"}',
      );
      const res = await post({ intent: "answer", field: "funFact", value: "idk" });
      const body = await res.json();
      expect(body.savedField).toBeNull();
      expect(updateProfileFields).not.toHaveBeenCalled();
      const [call] = vi.mocked(generateShortText).mock.calls;
      expect((call[0] as { system?: string }).system).toContain("NEVER save a deflection");
    });

    it("falls back to the scripted reply when the daily quota is spent", async () => {
      vi.mocked(isAiEnabled).mockReturnValue(true);
      vi.mocked(claimAiQuota).mockResolvedValue({
        ok: false,
        error: "limit",
        retryAfterSeconds: 60,
      } as never);
      const res = await post({ intent: "answer", field: "majors", value: "CS" });
      const body = await res.json();
      expect(body.say).toContain("aah interesting!");
      expect(body.savedField).toBe("majors");
      expect(generateShortText).not.toHaveBeenCalled();
    });

    it("falls back to the scripted parser when the model returns junk", async () => {
      aiReply("not json at all");
      const res = await post({ intent: "answer", field: "majors", value: "CS" });
      const body = await res.json();
      expect(body.savedField).toBe("majors");
      expect(updateProfileFields).toHaveBeenCalledWith("u1", { majors: ["CS"] }, { allowNetId: false });
      expect(body.say).toContain("aah interesting!");
    });
  });

  describe("choose", () => {
    const choose = (field: string, value: unknown) => post({ intent: "choose", field, value });
    const outbox = () => db.alumniChatMessage.createMany.mock.calls.at(-1)?.[0] as { data: { from: string; text: string }[] };
    const confirmedKeys = () => db.user.update.mock.calls.flatMap((c) => (c[0] as { data: { alumniConfirmedFields?: { push: string[] } } }).data.alumniConfirmedFields?.push ?? []);

    it("rejects an unknown field, a field with no choices and a bad body", async () => {
      expect((await choose("bogus", {})).status).toBe(400);
      expect((await choose("funFact", {})).status).toBe(400);
      expect((await choose("name", "yep")).status).toBe(400);
      expect((await choose("name", null)).status).toBe(400);
    });

    it("confirms the name without calling the extractor and records the exchange", async () => {
      const res = await choose("name", { confirmed: true });
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(confirmedKeys()).toContain("name");
      expect(generateShortText).not.toHaveBeenCalled();
      expect(body.savedField).toBe("name");
      expect(outbox().data[0]).toEqual({ userId: "u1", from: "you", text: "yep" });
    });

    it("rejects a name answer that is not a confirmation", async () => {
      expect((await choose("name", { confirmed: false })).status).toBe(400);
      expect(confirmedKeys()).toEqual([]);
    });

    describe("email", () => {
      beforeEach(() => {
        mockState({ ...emptyUser, email: "ada@example.com", personalEmail: "ada@example.com", dartmouthEmail: "ada@dartmouth.edu" }, ["name"]);
      });

      it("confirms with no code when the picked address is already the contact email", async () => {
        vi.mocked(chooseContactEmail).mockResolvedValue({ status: "unchanged" });
        const res = await choose("email", { address: "Ada@Example.com" });
        expect(chooseContactEmail).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", address: "ada@example.com" }));
        expect((await res.json()).savedField).toBe("email");
        expect(confirmedKeys()).toContain("email");
      });

      it("returns the code state for an address that needs one and does not confirm yet", async () => {
        vi.mocked(chooseContactEmail).mockResolvedValue({ status: "code_sent" });
        const res = await choose("email", { address: "ada@dali.dartmouth.edu" });
        const body = await res.json();
        expect(body.awaitingCode).toBe("ada@dali.dartmouth.edu");
        expect(body.savedField).toBeNull();
        expect(body.say).toContain("type the 6 digits");
        expect(body.say).not.toContain("Settings");
        expect(confirmedKeys()).not.toContain("email");
      });

      it("rejects an address that is not on file and the student address", async () => {
        expect((await choose("email", { address: "grace@example.com" })).status).toBe(400);
        expect((await choose("email", { address: "ada@dartmouth.edu" })).status).toBe(400);
        expect((await choose("email", {})).status).toBe(400);
        expect(chooseContactEmail).not.toHaveBeenCalled();
      });

      it("shows a refusal from the shared chooser as a 400", async () => {
        vi.mocked(chooseContactEmail).mockRejectedValue(new BadRequestError("Wait a minute before asking for another code."));
        const res = await choose("email", { address: "ada@example.com" });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toContain("Wait a minute");
      });

      it("confirms the email once the right code is entered", async () => {
        vi.mocked(confirmContactEmail).mockResolvedValue(undefined);
        const res = await post({ intent: "confirm-email", address: "ada@dali.dartmouth.edu", code: "123456" });
        expect(confirmContactEmail).toHaveBeenCalledWith(
          expect.objectContaining({ userId: "u1", address: "ada@dali.dartmouth.edu", code: "123456" }),
        );
        expect((await res.json()).savedField).toBe("email");
        expect(confirmedKeys()).toContain("email");
        expect(JSON.stringify(outbox())).not.toContain("123456");
      });

      it("keeps the email open on a wrong code", async () => {
        vi.mocked(confirmContactEmail).mockRejectedValue(new BadRequestError("That code didn't match. Check it and try again."));
        const res = await post({ intent: "confirm-email", address: "ada@dali.dartmouth.edu", code: "000000" });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toContain("didn't match");
        expect(confirmedKeys()).not.toContain("email");
      });

      it("rejects a confirm-email body without an address and a code", async () => {
        expect((await post({ intent: "confirm-email", address: "ada@example.com" })).status).toBe(400);
        expect(confirmContactEmail).not.toHaveBeenCalled();
      });
    });

    it("saves a class year through the profile updater and rejects what it rejects", async () => {
      await choose("classYear", { year: 2022 });
      expect(updateProfileFields).toHaveBeenCalledWith("u1", { classYear: 2022 }, { allowNetId: false });
      vi.mocked(updateProfileFields).mockRejectedValueOnce(new ProfileValidationError("classYear", "Class year must be a 4-digit year."));
      const res = await choose("classYear", { year: 1850 });
      expect(res.status).toBe(400);
      expect((await choose("classYear", { year: "2022" })).status).toBe(400);
      expect((await choose("classYear", { year: 2022.5 })).status).toBe(400);
    });

    it("saves the city with its geoname id so the alum lands on Map", async () => {
      await choose("currentLocation", { geonameId: 5110302, label: "Brooklyn, New York, United States" });
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        { currentLocation: "Brooklyn, New York, United States", currentLocationGeonameId: "5110302" },
        { allowNetId: false },
      );
    });

    it("rejects a city with no geoname id or label", async () => {
      expect((await choose("currentLocation", { label: "Brooklyn" })).status).toBe(400);
      expect((await choose("currentLocation", { geonameId: -1, label: "Brooklyn" })).status).toBe(400);
      expect((await choose("currentLocation", { geonameId: 1, label: " " })).status).toBe(400);
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    describe("history and roles", () => {
      const legacy = [
        { projectId: "p1", name: "Habitat Map", terms: ["20F"] },
        { projectId: "p2", name: "Hood AR", terms: ["21W", "21S"] },
      ];
      const projectRound = (projects: typeof legacy) => ({
        phase: "project" as const,
        options: [{ id: "d1", label: "Design" }],
        allOptions: [{ id: "d1", label: "Design" }, { id: "d2", label: "Development" }],
        selected: ["d1"],
        core: false,
        projects,
        total: 2,
      });
      const withRound = (round: ReturnType<typeof projectRound> | null) => {
        vi.mocked(loadRolesRound).mockResolvedValue(round);
      };

      it("confirms the history straight away when no project is missing a role", async () => {
        const body = await (await choose("history", { action: "looks-right" })).json();
        expect(body.savedField).toBe("history");
        expect(body.rolesRound).toBeNull();
        expect(confirmedKeys()).toContain("history");
      });

      it("asks which roles they had before confirming when projects are missing a role", async () => {
        vi.mocked(listLegacyProjects).mockResolvedValue(legacy);
        const body = await (await choose("history", { action: "looks-right" })).json();
        expect(body.savedField).toBeNull();
        expect(body.say).toContain("which roles did you have at DALI?");
        expect(confirmedKeys()).not.toContain("history");
      });

      it("saves the overall roles, then asks about the first project with N of M", async () => {
        vi.mocked(saveOverallRoles).mockResolvedValue({
          options: [{ id: "d1", label: "Design" }, { id: "d2", label: "Development" }],
          selected: ["d1", "d2"],
          fixed: [],
          coreLine: null,
          rows: [],
        });
        withRound(projectRound(legacy));
        const body = await (
          await choose("history", { action: "roles-overall", domainIds: ["d1", "d2"] })
        ).json();
        expect(saveOverallRoles).toHaveBeenCalledWith("u1", ["d1", "d2"]);
        expect(body.say).toContain("what did you do on Habitat Map?");
        expect(body.say).toContain("1 of 2");
        expect(body.savedField).toBeNull();
        expect(confirmedKeys()).not.toContain("history");
      });

      it("confirms the history when one overall role settled every project", async () => {
        vi.mocked(saveOverallRoles).mockResolvedValue({
          options: [{ id: "d1", label: "Design" }],
          selected: ["d1"],
          fixed: [],
          coreLine: null,
          rows: [],
        });
        const body = await (await choose("history", { action: "roles-overall", domainIds: ["d1"] })).json();
        expect(body.savedField).toBe("history");
        expect(body.say).toContain("Design on every project");
      });

      it("saves the pick and moves on to the next project", async () => {
        withRound(projectRound([legacy[1]]));
        const body = await (await choose("history", { action: "role", projectId: "p1", domainId: "d1" })).json();
        expect(setLegacyRole).toHaveBeenCalledWith("u1", "p1", "d1");
        expect(body.say).toContain("what did you do on Hood AR?");
        expect(outbox().data[0].text).toBe("Design");
      });

      it("confirms the history once the last project has a role", async () => {
        const body = await (await choose("history", { action: "role", projectId: "p2", domainId: "d2" })).json();
        expect(body.savedField).toBe("history");
        expect(confirmedKeys()).toContain("history");
      });

      it("stores a skip on the server and does not ask the project again", async () => {
        vi.mocked(skipRole).mockResolvedValue(true);
        withRound(projectRound([legacy[1]]));
        const body = await (await choose("history", { action: "role-skip", projectId: "p1" })).json();
        expect(skipRole).toHaveBeenCalledWith("u1", "p1");
        expect(setLegacyRole).not.toHaveBeenCalled();
        expect(body.rolesRound.projects.map((p: { projectId: string }) => p.projectId)).toEqual(["p2"]);
        expect(outbox().data[0].text).toBe("not sure, skip");
      });

      it("confirms when the last remaining project was skipped", async () => {
        vi.mocked(skipRole).mockResolvedValue(true);
        const body = await (await choose("history", { action: "role-skip", projectId: "p2" })).json();
        expect(body.savedField).toBe("history");
      });

      it("returns the pending round so a reload shows the project question", async () => {
        withRound(projectRound(legacy));
        const body = await (await choose("history", { action: "role-skip", projectId: "p1" })).json();
        expect(body.rolesRound.phase).toBe("project");
      });

      it("rejects a role the shared setter refuses", async () => {
        vi.mocked(setLegacyRole).mockRejectedValue(new BadRequestError("Pick one of the listed roles."));
        const res = await choose("history", { action: "role", projectId: "p1", domainId: "domain_legacy" });
        expect(res.status).toBe(400);
        expect(confirmedKeys()).not.toContain("history");
      });

      it("rejects an unknown action and a role with no project or domain", async () => {
        expect((await choose("history", { action: "bogus" })).status).toBe(400);
        expect((await choose("history", { action: "role", domainId: "d1" })).status).toBe(400);
        expect((await choose("history", { action: "role", projectId: "p1" })).status).toBe(400);
        expect(setLegacyRole).not.toHaveBeenCalled();
      });
    });

    describe("record confirms", () => {
      it("confirms a value on record without rewriting it", async () => {
        mockState({ ...emptyUser, classYear: 2022 }, ["name", "email"]);
        const body = await (await choose("classYear", { confirm: true })).json();
        expect(body.savedField).toBe("classYear");
        expect(updateProfileFields).not.toHaveBeenCalled();
        expect(confirmedKeys()).toContain("classYear");
      });

      it("refuses to confirm a field that has nothing on record", async () => {
        const res = await choose("majors", { confirm: true });
        expect(res.status).toBe(400);
        expect(confirmedKeys()).not.toContain("majors");
      });

      it("does not confirm a based in with no geoname until a city is picked", async () => {
        mockState({ ...emptyUser, currentLocation: "Brooklyn" }, ["name", "email"]);
        const res = await choose("currentLocation", { confirm: true });
        expect(res.status).toBe(400);
        expect(confirmedKeys()).not.toContain("currentLocation");
      });

      it("leaves a value on record unanswered in the profile until it is confirmed", async () => {
        mockState({ ...emptyUser, classYear: 2022 }, ["name", "email"]);
        const body = await (await choose("hometown", { label: "Austin, Texas, United States" })).json();
        expect(body.profile.classYear).toBeNull();
      });
    });

    it("saves the picked topics through the profile updater, trimmed and de-duplicated", async () => {
      await choose("askMeAbout", { items: [" Grad school ", "Grad school", "Startups"] });
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        { askMeAbout: ["Grad school", "Startups"] },
        { allowNetId: false },
      );
    });

    it("rejects an empty topic list and passes the form's list limits through", async () => {
      expect((await choose("askMeAbout", { items: [] })).status).toBe(400);
      expect((await choose("askMeAbout", { items: ["  "] })).status).toBe(400);
      vi.mocked(updateProfileFields).mockRejectedValueOnce(new ProfileValidationError("askMeAbout", "Pick up to 10 topics, 40 characters each."));
      expect((await choose("askMeAbout", { items: ["x"] })).status).toBe(400);
    });

    it("saves a birthday with a year as a date", async () => {
      await choose("birthday", { month: 6, day: 5, year: 2001 });
      expect(updateProfileFields).toHaveBeenCalledWith("u1", { birthday: "2001-06-05" }, { allowNetId: false });
      expect(outbox().data[0].text).toBe("June 5 2001");
    });

    it("rejects a birthday without a year", async () => {
      expect((await choose("birthday", { month: 2, day: 29 })).status).toBe(400);
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("rejects dates that do not exist", async () => {
      expect((await choose("birthday", { month: 2, day: 30, year: 2001 })).status).toBe(400);
      expect((await choose("birthday", { month: 13, day: 1, year: 2001 })).status).toBe(400);
      expect((await choose("birthday", { month: 6, day: 5, year: 1850 })).status).toBe(400);
      expect((await choose("birthday", { day: 5 })).status).toBe(400);
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("saves several dietary choices joined with commas", async () => {
      await choose("dietaryRestrictions", { items: ["Vegan", "Gluten-free", "No peanuts"] });
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        { dietaryRestrictions: "Vegan, Gluten-free, No peanuts" },
        { allowNetId: false },
      );
      expect(confirmedKeys()).toContain("dietaryRestrictions");
    });

    it("keeps None exclusive, saves it as empty and confirms the field", async () => {
      await choose("dietaryRestrictions", { items: ["None", "Vegan"] });
      expect(updateProfileFields).toHaveBeenCalledWith("u1", { dietaryRestrictions: "" }, { allowNetId: false });
      expect(confirmedKeys()).toContain("dietaryRestrictions");
    });

    it("rejects an empty dietary list", async () => {
      expect((await choose("dietaryRestrictions", { items: [] })).status).toBe(400);
      expect(updateProfileFields).not.toHaveBeenCalled();
    });

    it("saves the five open-to choices the way finishing the form does", async () => {
      await choose("openTo", { coffeeChats: true, resumeReviews: true, partnerReferrals: false, mentoring: false, speaking: true });
      expect(updateProfileFields).toHaveBeenCalledWith(
        "u1",
        {
          openTo: {
            coffeeChats: true,
            resumeReviews: true,
            portfolioReviews: true,
            mentoring: false,
            speaking: true,
          },
        },
        { allowNetId: false },
      );
      expect(confirmedKeys()).toContain("openTo");
    });

    it("accepts all five off and rejects a missing or non-boolean choice", async () => {
      const off = { coffeeChats: false, resumeReviews: false, partnerReferrals: false, mentoring: false, speaking: false };
      expect((await choose("openTo", off)).status).toBe(200);
      expect((await choose("openTo", { ...off, speaking: "yes" })).status).toBe(400);
      expect((await choose("openTo", { coffeeChats: true })).status).toBe(400);
    });

    it("still lets every optional field be skipped, and the answer intent stays for free text", async () => {
      mockState(emptyUser, ["name", "email"]);
      for (const field of ["classYear", "currentLocation", "history", "askMeAbout", "birthday", "dietaryRestrictions", "openTo"]) {
        expect((await post({ intent: "skip", field })).status).toBe(200);
      }
      expect((await post({ intent: "answer", field: "funFact", value: "Builds synths" })).status).toBe(200);
    });
  });

  describe("skip", () => {
    it("stores the skip on the avatar and moves on to the next question", async () => {
      mockState(emptyUser, ["name", "email"]);
      const res = await post({ intent: "skip", field: "classYear" });
      expect(res.status).toBe(200);
      expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({
        where: { userId: "u1", NOT: { skippedFields: { has: "classYear" } } },
        data: { skippedFields: { push: "classYear" } },
      });
      const body = await res.json();
      expect(body.say).toContain("no worries!");
      expect(db.alumniChatMessage.createMany).toHaveBeenCalledWith({
        data: [
          { userId: "u1", from: "you", text: "Skip that one" },
          { userId: "u1", from: "tim", text: body.say },
        ],
      });
    });

    it.each(["name", "email"])("rejects skipping the required %s question", async (field) => {
      const res = await post({ intent: "skip", field });
      expect(res.status).toBe(400);
      expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
    });

    it("rejects an unknown field", async () => {
      expect((await post({ intent: "skip", field: "bogus" })).status).toBe(400);
    });

    it("refuses without an avatar", async () => {
      db.pixelAvatar.findUnique.mockResolvedValue(null);
      const res = await post({ intent: "skip", field: "classYear" });
      expect(res.status).toBe(400);
      expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
    });

    it("does not ask a stored skip again and counts it toward completion", async () => {
      mockState(emptyUser, ["name", "email"], 0, ["classYear", "currentLocation"]);
      const res = await post({ intent: "skip", field: "currentLocation" });
      const body = await res.json();
      expect(body.profile.classYear).toBe("skipped");
      expect(body.profile.currentLocation).toBe("skipped");
      expect(body.say).not.toContain("class year");
      expect(body.percent).toBe(Math.round((4 / ALUMNI.length) * 100));
    });

    it("marks onboarding finished and the quest complete when the skip leaves nothing to ask", async () => {
      const rest = ALUMNI.map((f) => f.key).filter((k) => !["name", "email", "hometown"].includes(k));
      mockState(emptyUser, ["name", "email"], 0, [...rest, "hometown"]);
      const res = await post({ intent: "skip", field: "hometown" });
      expect((await res.json()).percent).toBe(100);
      expect(db.user.updateMany).toHaveBeenCalledWith({
        where: { id: "u1", alumniOnboardedAt: null },
        data: { alumniOnboardedAt: expect.any(Date) },
      });
      expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({
        where: { userId: "u1", questCompletedAt: null },
        data: { questCompletedAt: expect.any(Date), coins: { increment: 25 } },
      });
    });

    it("keeps onboarding open while a question is left", async () => {
      mockState(emptyUser, ["name", "email"]);
      await post({ intent: "skip", field: "classYear" });
      expect(db.user.updateMany).not.toHaveBeenCalled();
    });
  });

  describe("finish", () => {
    it("is no longer an intent", async () => {
      mockState(emptyUser, ["name", "email"], 0, ALUMNI.map((f) => f.key));
      const res = await post({ intent: "finish", skipped: ALUMNI.map((f) => f.key) });
      expect(res.status).toBe(400);
      expect(db.user.updateMany).not.toHaveBeenCalled();
    });
  });
});
