import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  remind: vi.fn(),
  expire: vi.fn(),
  accounts: vi.fn(),
  webhooks: vi.fn(),
  deliver: vi.fn(),
  prune: vi.fn(),
  skip: vi.fn(),
}));
vi.mock("~/lib/api-key-expiry.server", () => ({ remindExpiringKeys: h.remind, auditExpiredKeys: h.expire }));
vi.mock("~/lib/service-accounts.server", () => ({ disableAccountsOfOffboardedMembers: h.accounts }));
vi.mock("~/lib/webhooks/subscriptions.server", () => ({ disableWebhooksOfOffboardedMembers: h.webhooks }));
vi.mock("~/lib/webhooks/deliver.server", () => ({ DELIVERY_CONCURRENCY: 8, runDeliveryPass: h.deliver, pruneDeliveries: h.prune, webhookDeliverySkipReason: h.skip }));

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
  h.deliver.mockResolvedValue(0);
  h.prune.mockResolvedValue(0);
  h.skip.mockReturnValue(null);
});

describe("developer-access-sweep", () => {
  it("runs the reminders, the expiry audit and both off-boarding sweeps", async () => {
    h.remind.mockResolvedValue(2);
    h.expire.mockResolvedValue(1);
    h.accounts.mockResolvedValue(1);
    h.webhooks.mockResolvedValue(3);
    const result = await runDeveloperAccessSweep(ctx());
    expect(h.remind).toHaveBeenCalledWith(NOW);
    expect(h.expire).toHaveBeenCalledWith(NOW);
    expect(result).toEqual({ items: 7, note: "2 reminded, 1 expired, 1 accounts and 3 webhooks turned off" });
  });

  it("has nothing to say on a quiet run", async () => {
    expect(await runDeveloperAccessSweep(ctx())).toEqual({ items: 0, note: undefined });
  });
});

describe("webhook-deliver", () => {
  it("declares the per-run cap and delivery retention as job settings", () => {
    expect(WEBHOOK_DELIVER_SETTINGS).toEqual([
      expect.objectContaining({ key: "maxPerRun", default: 200 }),
      expect.objectContaining({ key: "retentionDays", default: 30 }),
    ]);
  });

  it("delivers up to the cap and prunes by the retention setting", async () => {
    h.deliver.mockResolvedValue(12);
    h.prune.mockResolvedValue(5);
    const result = await runWebhookDeliver(ctx({ maxPerRun: 50, retentionDays: 14 }));
    expect(h.deliver).toHaveBeenCalledWith({ maxPerRun: 50 });
    expect(h.prune).toHaveBeenCalledWith(NOW, 14);
    expect(result).toEqual({ items: 12, note: "pruned 5" });
  });

  it("leaves deliveries pending and says why when delivery is off, but still prunes", async () => {
    h.skip.mockReturnValue("not delivering outside prod (set WEBHOOKS_DELIVER=1)");
    h.prune.mockResolvedValue(2);
    const result = await runWebhookDeliver(ctx({ maxPerRun: 50, retentionDays: 14 }));
    expect(h.deliver).not.toHaveBeenCalled();
    expect(result).toEqual({ items: 0, note: "not delivering outside prod (set WEBHOOKS_DELIVER=1); pruned 2" });
  });
});
