import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  remind: vi.fn(),
  expire: vi.fn(),
  accounts: vi.fn(),
  webhooks: vi.fn(),
  deliver: vi.fn(),
  prune: vi.fn(),
  skip: vi.fn(),
  appEnv: vi.fn(),
}));
vi.mock("~/lib/api-key-expiry.server", () => ({ remindExpiringKeys: h.remind, auditExpiredKeys: h.expire }));
vi.mock("~/lib/service-accounts.server", () => ({ disableAccountsOfOffboardedMembers: h.accounts }));
vi.mock("~/lib/webhooks/subscriptions.server", () => ({ disableWebhooksOfOffboardedMembers: h.webhooks }));
vi.mock("~/lib/app-env", () => ({ getAppEnv: h.appEnv }));
vi.mock("~/lib/webhooks/deliver.server", () => ({ DELIVERY_CONCURRENCY: 8, runDeliveryPass: h.deliver, pruneDeliveries: h.prune, webhookDeliverySkipReason: h.skip }));

import type { JobFailures } from "~/lib/job-failures.server";
import { runDeveloperAccessSweep } from "../developer-access.server";
import { WEBHOOK_DELIVER_SETTINGS, runWebhookDeliver } from "../webhook-deliver.server";

const NOW = new Date("2026-12-04T12:00:00Z");
const ctx = (settings: Record<string, number> = {}) => ({ now: NOW, lastSuccessAt: null, settings });

beforeEach(() => {
  vi.resetAllMocks();
  h.remind.mockResolvedValue(0);
  h.expire.mockResolvedValue(0);
  h.accounts.mockResolvedValue(0);
  h.webhooks.mockResolvedValue(0);
  h.deliver.mockResolvedValue(tally());
  h.prune.mockResolvedValue(0);
  h.skip.mockReturnValue(null);
  h.appEnv.mockReturnValue("prod");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

function tally(over: Partial<{ claimed: number; delivered: number; receiverFailed: number; gaveUp: number }> = {}) {
  return { claimed: 0, delivered: 0, receiverFailed: 0, gaveUp: 0, ...over };
}

describe("developer-access-sweep", () => {
  it("runs the reminders, the expiry audit and both off-boarding sweeps", async () => {
    h.remind.mockResolvedValue(2);
    h.expire.mockResolvedValue(1);
    h.accounts.mockResolvedValue(1);
    h.webhooks.mockResolvedValue(3);
    const result = await runDeveloperAccessSweep(ctx());
    expect(h.remind).toHaveBeenCalledWith(NOW, expect.anything());
    expect(h.expire).toHaveBeenCalledWith(NOW, expect.anything());
    expect(result).toEqual({
      items: 7,
      failed: 0,
      errors: [],
      note: "2 reminded, 1 expired, 1 accounts and 3 webhooks turned off",
    });
  });

  it("has nothing to say on a quiet run", async () => {
    expect(await runDeveloperAccessSweep(ctx())).toEqual({ items: 0, failed: 0, errors: [], note: undefined });
  });

  it("reports failures each step recorded, alongside what succeeded", async () => {
    h.remind.mockImplementation(async (_now: Date, failures: JobFailures) => {
      failures.record("expiry reminder for key k1", new Error("notify down"));
      return 1;
    });
    h.expire.mockImplementation(async (_now: Date, failures: JobFailures) => {
      failures.record("expiry audit for key k2", new Error("db down"));
      return 0;
    });
    h.accounts.mockImplementation(async (failures: JobFailures) => {
      failures.record("notice for service account sa1", new Error("notify down"));
      return 1;
    });
    const result = await runDeveloperAccessSweep(ctx());
    expect(result).toMatchObject({
      items: 2,
      failed: 3,
      errors: [
        "expiry reminder for key k1: notify down",
        "expiry audit for key k2: db down",
        "notice for service account sa1: notify down",
      ],
    });
  });
});

describe("webhook-deliver", () => {
  it("declares the per-run cap and delivery retention as job settings", () => {
    expect(WEBHOOK_DELIVER_SETTINGS).toEqual([
      expect.objectContaining({ key: "maxPerRun", default: 200 }),
      expect.objectContaining({ key: "retentionDays", default: 30 }),
    ]);
  });

  it("counts delivered deliveries as items and prunes by the retention setting", async () => {
    h.deliver.mockResolvedValue(tally({ claimed: 12, delivered: 12 }));
    h.prune.mockResolvedValue(5);
    const result = await runWebhookDeliver(ctx({ maxPerRun: 50, retentionDays: 14 }));
    expect(h.deliver).toHaveBeenCalledWith({ maxPerRun: 50, failures: expect.anything() });
    expect(h.prune).toHaveBeenCalledWith(NOW, 14);
    expect(result).toEqual({ items: 12, failed: 0, errors: [], note: "pruned 5" });
  });

  it("puts receiver failures in the note, not in failed", async () => {
    h.deliver.mockResolvedValue(tally({ claimed: 10, delivered: 6, receiverFailed: 3, gaveUp: 1 }));
    const result = await runWebhookDeliver(ctx({ maxPerRun: 50, retentionDays: 14 }));
    expect(result).toEqual({ items: 6, failed: 0, errors: [], note: "3 failed at the receiver; 1 gave up" });
  });

  it("reports bookkeeping and unreadable-secret failures as failed", async () => {
    h.deliver.mockImplementation(async ({ failures }: { failures: JobFailures }) => {
      failures.record("delivery d1", "The signing secret could not be read.");
      failures.record("delivery d2", new Error("db blip"));
      return tally({ claimed: 3, delivered: 1 });
    });
    const result = await runWebhookDeliver(ctx({ maxPerRun: 50, retentionDays: 14 }));
    expect(result).toMatchObject({
      items: 1,
      failed: 2,
      errors: ["delivery d1: The signing secret could not be read.", "delivery d2: db blip"],
    });
  });

  it("says so when the run stopped at the cap", async () => {
    h.deliver.mockResolvedValue(tally({ claimed: 50, delivered: 50 }));
    const result = await runWebhookDeliver(ctx({ maxPerRun: 50, retentionDays: 14 }));
    expect(result.note).toBe("stopped at 50; the rest run next time");
  });

  it("leaves deliveries pending and says why when delivery is off outside prod, but still prunes", async () => {
    h.appEnv.mockReturnValue("staging");
    h.skip.mockReturnValue("not delivering outside prod (set WEBHOOKS_DELIVER=1)");
    h.prune.mockResolvedValue(2);
    const result = await runWebhookDeliver(ctx({ maxPerRun: 50, retentionDays: 14 }));
    expect(h.deliver).not.toHaveBeenCalled();
    expect(result).toEqual({
      items: 0,
      failed: 0,
      errors: [],
      note: "not delivering outside prod (set WEBHOOKS_DELIVER=1); pruned 2",
    });
  });

  it("throws in prod when the signing key is missing", async () => {
    h.skip.mockReturnValue("WEBHOOK_SECRET_KEY is not configured");
    await expect(runWebhookDeliver(ctx({ maxPerRun: 50, retentionDays: 14 }))).rejects.toThrow(
      "WEBHOOK_SECRET_KEY is not configured",
    );
    expect(h.deliver).not.toHaveBeenCalled();
  });
});
