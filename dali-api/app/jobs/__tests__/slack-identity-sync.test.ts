import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/slack/lib/slack-sync.server", () => ({
  syncSlackUserId: vi.fn(),
}));
vi.mock("~/slack/lib/slack-client", () => ({
  slackConfigured: vi.fn(() => true),
}));
vi.mock("~/lib/app-env", () => ({ getAppEnv: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { syncSlackUserId } from "~/slack/lib/slack-sync.server";
import { slackConfigured } from "~/slack/lib/slack-client";
import { getAppEnv } from "~/lib/app-env";
import { runSlackIdentitySync } from "~/jobs/slack-identity-sync.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockSync = syncSlackUserId as unknown as ReturnType<typeof vi.fn>;
const mockConfigured = slackConfigured as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-08-18T12:00:00Z");
const ctx = (maxApiPerRun = 200) => ({
  now: NOW,
  lastSuccessAt: null,
  settings: { maxApiPerRun },
});

beforeEach(() => {
  vi.resetAllMocks();
  mockConfigured.mockReturnValue(true);
  vi.mocked(getAppEnv).mockReturnValue("prod");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runSlackIdentitySync", () => {
  it("looks up only unlinked members and counts the newly linked", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }, { id: "u3" }]);
    mockSync
      .mockResolvedValueOnce({ status: "ok", slackUserId: "U1" })
      .mockResolvedValueOnce({ status: "skipped", slackUserId: null })
      .mockResolvedValueOnce({ status: "ok", slackUserId: "U3" });

    const result = await runSlackIdentitySync(ctx());

    expect(result).toEqual({ items: 3, failed: 0, errors: [], note: "3 checked, 2 newly linked" });
    expect(mockSync).toHaveBeenCalledWith("u1", { throwOnLookupError: true });
    const where = mockPrisma.user.findMany.mock.calls[0][0].where;
    expect(where.slackUserId).toBeNull();
    expect(where.OR).toEqual([
      { daliMember: { isNot: null } },
      { daliEmail: { not: null } },
    ]);
    expect(where.NOT).toEqual({
      daliEmail: null,
      dartmouthEmail: null,
      personalEmail: null,
    });
  });

  it("caps lookups at maxApiPerRun and says so when it hits the cap", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }]);
    mockSync.mockResolvedValue({ status: "ok", slackUserId: "U9" });

    const result = await runSlackIdentitySync(ctx(2));

    expect(mockPrisma.user.findMany.mock.calls[0][0].take).toBe(2);
    expect(result.note).toContain("hit the per-run cap");
  });

  it("counts a failed lookup and keeps sweeping", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }]);
    mockSync
      .mockRejectedValueOnce(new Error("An API error occurred: ratelimited"))
      .mockResolvedValueOnce({ status: "ok", slackUserId: "U2" });

    const result = await runSlackIdentitySync(ctx());

    expect(mockSync).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      items: 1,
      failed: 1,
      errors: ["user u1: An API error occurred: ratelimited"],
      note: "1 checked, 1 newly linked",
    });
  });

  it("reports a revoked token as every lookup failing", async () => {
    mockPrisma.user.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }]);
    mockSync.mockRejectedValue(new Error("An API error occurred: invalid_auth"));

    expect(await runSlackIdentitySync(ctx())).toMatchObject({ items: 0, failed: 2 });
  });

  it("fails the run in prod without a bot token", async () => {
    mockConfigured.mockReturnValue(false);

    await expect(runSlackIdentitySync(ctx())).rejects.toThrow("SLACK_BOT_TOKEN is not set");
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });

  it.each(["staging", "dev"])("skips with a note on %s without a bot token", async (env) => {
    mockConfigured.mockReturnValue(false);
    vi.mocked(getAppEnv).mockReturnValue(env as "staging" | "dev");

    expect(await runSlackIdentitySync(ctx())).toEqual({ items: 0, note: "SLACK_BOT_TOKEN not set, skipped" });
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
  });
});
