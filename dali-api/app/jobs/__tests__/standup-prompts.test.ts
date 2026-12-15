import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/slack/lib/slack-client", () => ({
  slackConfigured: vi.fn().mockReturnValue(true),
  postMessage: vi.fn().mockResolvedValue({ ts: "1" }),
}));
const appEnv = vi.hoisted(() => vi.fn(() => "development"));
vi.mock("~/lib/app-env", async (importOriginal) => ({ ...(await importOriginal<object>()), getAppEnv: appEnv }));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(async () => ({ id: "om-test", deduped: false })),
  drainNow: vi.fn(async () => {}),
}));

import { prisma } from "~/lib/db.server";
import { slackConfigured } from "~/slack/lib/slack-client";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { runStandupPrompts } from "~/jobs/standup-prompts.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockEnqueue = enqueueOutbound as unknown as ReturnType<typeof vi.fn>;
const mockDrain = drainNow as unknown as ReturnType<typeof vi.fn>;

// Wednesday 2026-07-15, 14:30 UTC = 10:30 ET.
const WEEKDAY_1030_ET = new Date("2026-07-15T14:30:00Z");
// Saturday 2026-07-18.
const SATURDAY = new Date("2026-07-18T14:30:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  appEnv.mockReturnValue("development");
  (slackConfigured as unknown as ReturnType<typeof vi.fn>).mockReturnValue(true);
  process.env.NOTIFY_SLACK_DM_OVERRIDE = "1";
  mockPrisma.project.findMany.mockResolvedValue([
    { id: "p1", slackChannelId: "C1" },
    { id: "p2", slackChannelId: "C2" },
  ]);
});

afterEach(() => {
  delete process.env.NOTIFY_SLACK_DM_OVERRIDE;
});

describe("standup-prompts", () => {
  it("posts to every Active project channel once the send hour passes", async () => {
    const result = await runStandupPrompts({
      now: WEEKDAY_1030_ET,
      lastSuccessAt: null,
      settings: { sendHourEt: 10 },
    });

    expect(mockPrisma.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "Active", slackChannelId: { not: null } },
      }),
    );
    // One enqueueOutbound call per project channel, each with channel:"slack_channel"
    const channelCalls = mockEnqueue.mock.calls
      .map((c: any[]) => c[0])
      .filter((a: any) => a.channel === "slack_channel");
    expect(channelCalls).toHaveLength(2);
    expect(channelCalls.find((c: any) => c.target === "C1")).toBeDefined();
    expect(channelCalls.find((c: any) => c.target === "C2")).toBeDefined();
    expect(result.items).toBe(2);
  });

  it("keys each post on the ET day, so an evening retry after a partial failure reuses the morning's keys", async () => {
    const lastSuccessAt = new Date("2026-07-14T14:30:00Z");
    await runStandupPrompts({ now: WEEKDAY_1030_ET, lastSuccessAt, settings: { sendHourEt: 10 } });
    // Wednesday 20:30 ET is Thursday in UTC.
    await runStandupPrompts({ now: new Date("2026-07-16T00:30:00Z"), lastSuccessAt, settings: { sendHourEt: 10 } });
    const keys = mockEnqueue.mock.calls.map((c: any[]) => c[0].dedupKey);
    expect(keys).toEqual([
      "slack.standup:p1:2026-07-15",
      "slack.standup:p2:2026-07-15",
      "slack.standup:p1:2026-07-15",
      "slack.standup:p2:2026-07-15",
    ]);
  });

  it("does not post before the send hour", async () => {
    const result = await runStandupPrompts({
      now: new Date("2026-07-15T13:30:00Z"), // 9:30 ET
      lastSuccessAt: null,
      settings: { sendHourEt: 10 },
    });

    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("does not post twice in one day", async () => {
    const result = await runStandupPrompts({
      now: WEEKDAY_1030_ET,
      lastSuccessAt: new Date("2026-07-15T14:10:00Z"), // already ran today
      settings: { sendHourEt: 10 },
    });

    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("skips weekends", async () => {
    const result = await runStandupPrompts({
      now: SATURDAY,
      lastSuccessAt: null,
      settings: { sendHourEt: 10 },
    });

    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(result.note).toContain("weekend");
  });

  it("stays quiet off prod without the override", async () => {
    delete process.env.NOTIFY_SLACK_DM_OVERRIDE;

    const result = await runStandupPrompts({
      now: WEEKDAY_1030_ET,
      lastSuccessAt: null,
      settings: { sendHourEt: 10 },
    });

    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(result).toEqual({ items: 0, note: "not prod" });
  });

  it("keeps posting to other channels when one enqueue fails, and counts the failure", async () => {
    mockEnqueue.mockRejectedValueOnce(new Error("channel_not_found"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await runStandupPrompts({
      now: WEEKDAY_1030_ET,
      lastSuccessAt: null,
      settings: { sendHourEt: 10 },
    });

    expect(mockEnqueue).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["project p1: channel_not_found"] });
    err.mockRestore();
  });

  it("throws in prod when Slack is not configured", async () => {
    appEnv.mockReturnValue("prod");
    (slackConfigured as unknown as ReturnType<typeof vi.fn>).mockReturnValue(false);

    await expect(
      runStandupPrompts({ now: WEEKDAY_1030_ET, lastSuccessAt: null, settings: { sendHourEt: 10 } }),
    ).rejects.toThrow("SLACK_BOT_TOKEN is not set");
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("returns a note outside prod when Slack is not configured", async () => {
    (slackConfigured as unknown as ReturnType<typeof vi.fn>).mockReturnValue(false);

    const result = await runStandupPrompts({
      now: WEEKDAY_1030_ET,
      lastSuccessAt: null,
      settings: { sendHourEt: 10 },
    });

    expect(result).toEqual({ items: 0, note: "slack not configured" });
  });
});
