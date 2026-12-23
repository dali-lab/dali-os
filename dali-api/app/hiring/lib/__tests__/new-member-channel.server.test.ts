import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/hiring/lib/new-member-cohort.server", () => ({ getNewMemberIdsForTerm: vi.fn() }));
vi.mock("~/slack/lib/send-gate", () => ({ slackSendAllowed: vi.fn() }));
vi.mock("~/slack/lib/slack-client", () => ({
  ensureChannel: vi.fn(),
  inviteUsersToChannel: vi.fn(),
  slackConfigured: vi.fn(),
  slackErrorMessage: (err: Error) => err.message,
  SLACK_NOT_CONFIGURED_MESSAGE: "SLACK_BOT_TOKEN not set.",
}));
vi.mock("~/slack/lib/channel-audience.server", () => ({ coreAndAdminCandidates: vi.fn(), SLACK_INVITE_SELECT: { id: true } }));
vi.mock("~/slack/lib/slack-sync.server", () => ({ resolveSlackIdsForInvite: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { getNewMemberIdsForTerm } from "~/hiring/lib/new-member-cohort.server";
import { slackSendAllowed } from "~/slack/lib/send-gate";
import { ensureChannel, inviteUsersToChannel, slackConfigured } from "~/slack/lib/slack-client";
import { coreAndAdminCandidates } from "~/slack/lib/channel-audience.server";
import { resolveSlackIdsForInvite } from "~/slack/lib/slack-sync.server";
import { setUpNewMemberChannel } from "../new-member-channel.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const request = new Request("http://localhost/hiring/onboarding");
const run = () => setUpNewMemberChannel({ termId: "t-27w", actorId: "core-1", request });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(slackSendAllowed).mockReturnValue(true);
  vi.mocked(slackConfigured).mockReturnValue(true);
  mockPrisma.term!.findUnique.mockResolvedValue({ id: "t-27w", code: "27W" });
  mockPrisma.user!.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }, { id: "core-1" }]);
  vi.mocked(getNewMemberIdsForTerm).mockResolvedValue(["u1", "u2"]);
  vi.mocked(coreAndAdminCandidates).mockResolvedValue([{ id: "core-2" }, { id: "admin-1" }] as never);
  vi.mocked(resolveSlackIdsForInvite).mockResolvedValue({ slackIds: ["S1", "S2", "SC"], unresolvedUserIds: [] });
  vi.mocked(ensureChannel).mockResolvedValue({ id: "C1", name: "new-membs-27w", created: true });
  vi.mocked(inviteUsersToChannel).mockResolvedValue({ invited: 3, skipped: 0 });
});

describe("setUpNewMemberChannel", () => {
  it("creates the term's channel and invites its new members, Core, admins and the person running it", async () => {
    expect(await run()).toEqual({ ok: true, message: "Created #new-membs-27w and added 3 people." });
    expect(getNewMemberIdsForTerm).toHaveBeenCalledWith("t-27w");
    expect(mockPrisma.user!.findMany.mock.calls[0]![0].where).toEqual({ id: { in: ["u1", "u2", "core-1"] } });
    expect(coreAndAdminCandidates).toHaveBeenCalledWith("t-27w");
    expect(vi.mocked(resolveSlackIdsForInvite).mock.calls[0]![0].map((p) => p.id)).toEqual([
      "u1",
      "u2",
      "core-1",
      "core-2",
      "admin-1",
    ]);
    expect(ensureChannel).toHaveBeenCalledExactlyOnceWith("new-membs-27w");
    expect(inviteUsersToChannel).toHaveBeenCalledExactlyOnceWith("C1", ["S1", "S2", "SC"]);
    expect(logAuditEvent).toHaveBeenCalledWith({
      action: "hiring.new_member_channel",
      userId: "core-1",
      metadata: { termId: "t-27w", channel: "new-membs-27w", invited: 3 },
      request,
    });
  });

  it("on a re-run, reports who was already in and which new members aren't on Slack", async () => {
    vi.mocked(resolveSlackIdsForInvite).mockResolvedValue({ slackIds: ["S1"], unresolvedUserIds: ["u2", "core-1", "admin-1"] });
    vi.mocked(ensureChannel).mockResolvedValue({ id: "C1", name: "new-membs-27w", created: false });
    vi.mocked(inviteUsersToChannel).mockResolvedValue({ invited: 1, skipped: 2 });
    expect(await run()).toEqual({
      ok: true,
      message:
        "Found #new-membs-27w and added 1 person. 2 already in it. 1 not on Slack yet. Run this again once they join.",
    });
  });

  it.each([
    ["outside production", () => vi.mocked(slackSendAllowed).mockReturnValue(false), 400, "Slack channels can only be created in production."],
    ["without a Slack token", () => vi.mocked(slackConfigured).mockReturnValue(false), 400, "SLACK_BOT_TOKEN not set."],
    ["for an unknown term", () => mockPrisma.term!.findUnique.mockResolvedValue(null), 404, "Term not found."],
    ["when nobody new starts that term", () => vi.mocked(getNewMemberIdsForTerm).mockResolvedValue([]), 400, "No new members start in 27W yet."],
  ])("creates nothing %s", async (_name, arrange, status, error) => {
    arrange();
    expect(await run()).toEqual({ ok: false, status, error });
    expect(ensureChannel).not.toHaveBeenCalled();
    expect(inviteUsersToChannel).not.toHaveBeenCalled();
  });

  it("returns Slack's error and logs nothing when Slack fails", async () => {
    vi.mocked(inviteUsersToChannel).mockRejectedValue(new Error("missing_scope"));
    expect(await run()).toEqual({ ok: false, status: 500, error: "missing_scope" });
    expect(logAuditEvent).not.toHaveBeenCalled();
  });
});
