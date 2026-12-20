import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/members/lib/profile-update.server", () => ({
  updateProfileFields: vi.fn(),
  ProfileConflictError: class extends Error {},
}));
vi.mock("~/members/lib/legacy-roles.server", () => ({
  listRoleOptions: vi.fn(),
  saveOverallRoles: vi.fn(),
  setLegacyRole: vi.fn(),
  skipRole: vi.fn(),
}));
vi.mock("~/members/lib/contact-email.server", () => ({ chooseContactEmail: vi.fn(), confirmContactEmail: vi.fn() }));
vi.mock("~/alumni/lib/quest-roles.server", () => ({ ROLES_OVERALL_QUESTION: "roles?", reviewHistory: vi.fn() }));
vi.mock("~/alumni/lib/alumni-onboarding.server", () => ({ saveBasedIn: vi.fn(), saveHometown: vi.fn() }));
const game = vi.hoisted(() => ({ confirmQuestField: vi.fn(), loadQuestState: vi.fn(), questProgress: vi.fn() }));
vi.mock("~/alumni/lib/alumni-game.server", () => game);

import { mockedPrisma } from "~/test-utils/prisma";
import { MEMBER_WRAP_UP, SKIPPED_ANSWER, questFieldsFor, type QuestProfile } from "~/alumni/lib/quest";
import { chooseQuest } from "../quest-choose.server";

const db = mockedPrisma();
const request = new Request("http://localhost/");

function profileNextAt(key: string): QuestProfile {
  let reached = false;
  return Object.fromEntries(
    questFieldsFor(false).map((f) => {
      if (f.key === key) reached = true;
      return [f.key, reached ? null : "x"];
    }),
  ) as QuestProfile;
}

beforeEach(() => {
  vi.clearAllMocks();
  db.alumniChatMessage.createMany.mockResolvedValue({ count: 2 } as never);
});

describe("chooseQuest confirm", () => {
  it("turns down a choice for a field the member isn't asked, like the alumni open-to list", async () => {
    game.loadQuestState.mockResolvedValue({ ctx: { member: true }, profile: { name: "Ada Lovelace", hometown: null } });
    const out = await chooseQuest({ request, userId: "u1", field: "openTo", value: { coffeeChats: true } });
    expect(out).toMatchObject({ ok: false });
    expect(game.questProgress).not.toHaveBeenCalled();
  });

  it("tells a member they're good to go after the last answer", async () => {
    const ctx = { member: true, record: { hometown: "Austin" } };
    game.loadQuestState.mockResolvedValue({ ctx, profile: { name: "Ada Lovelace", hometown: null } });
    game.questProgress.mockResolvedValue({ profile: { name: "Ada Lovelace", hometown: "Austin" }, ctx, percent: 100 });
    const out = await chooseQuest({ request, userId: "u1", field: "hometown", value: { confirm: true } });
    expect(out).toMatchObject({ ok: true, say: MEMBER_WRAP_UP });
  });

  it("echoes the confirmed value in the saved reply and asks the next question with its value on file", async () => {
    const ctx = { record: { classYear: "2020", currentLocation: "New York City, New York" }, placeOnRecord: true };
    game.loadQuestState.mockResolvedValue({ ctx, profile: profileNextAt("name") });
    game.questProgress.mockResolvedValue({ profile: profileNextAt("currentLocation"), ctx, percent: 10 });
    const out = await chooseQuest({ request, userId: "u1", field: "classYear", value: { confirm: true } });
    expect(out).toMatchObject({
      ok: true,
      say: "a fine vintage haha.  last I heard you were in New York City, New York.  still there?",
    });
    expect(db.alumniChatMessage.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ from: "you", text: "yep, 2020" }), expect.objectContaining({ from: "tim" })],
    });
  });

  it("does not say 'and before that' after a skipped current job", async () => {
    const ctx = { record: { currentLocation: "Boston" }, placeOnRecord: true };
    game.loadQuestState.mockResolvedValue({ ctx, profile: profileNextAt("name") });
    const profile = { ...profileNextAt("pastWork"), work: SKIPPED_ANSWER } as QuestProfile;
    game.questProgress.mockResolvedValue({ profile, ctx, percent: 10 });
    const out = await chooseQuest({ request, userId: "u1", field: "currentLocation", value: { confirm: true } });
    expect(out).toMatchObject({ ok: true });
    expect((out as { say: string }).say).toContain("any past jobs?");
    expect((out as { say: string }).say).not.toContain("and before that");
  });
});
