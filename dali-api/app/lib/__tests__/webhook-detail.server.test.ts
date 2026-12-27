import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  prisma: {
    webhookSubscription: { findUnique: vi.fn() },
    webhookDelivery: { count: vi.fn() },
  },
}));
vi.mock("~/lib/db.server", () => db);
const subs = vi.hoisted(() => ({
  deleteWebhook: vi.fn(),
  getWebhook: vi.fn(),
  listDeliveries: vi.fn(),
  retryDelivery: vi.fn(),
  revealWebhookSecret: vi.fn(),
  rotateWebhookSecret: vi.fn(),
  sendTestEvent: vi.fn(),
  updateWebhook: vi.fn(),
}));
vi.mock("~/lib/webhooks/subscriptions.server", () => subs);
vi.mock("~/lib/webhooks/secret.server", () => ({ webhookSecretBox: { configured: () => true } }));

import { loadWebhookDetail, runWebhookIntent, webhookErrorResponse } from "~/lib/webhook-detail.server";
import { BadRequestError, NotFoundError } from "~/lib/http-error";

const request = new Request("http://localhost/x", { method: "POST" });

function run(fields: Record<string, string | string[]>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const item of Array.isArray(v) ? v : [v]) form.append(k, item);
  return runWebhookIntent({ id: "w1", form, actorUserId: "u1", request });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("runWebhookIntent", () => {
  it.each([
    [{ intent: "rename", name: "New name" }, { name: "New name" }],
    [{ intent: "update-url", url: "https://example.dev/hook" }, { url: "https://example.dev/hook" }],
    [{ intent: "update-events", eventTypes: ["a.b", "c.d"] }, { eventTypes: ["a.b", "c.d"] }],
    [{ intent: "enable" }, { enabled: true }],
    [{ intent: "disable" }, { enabled: false }],
  ])("%j updates only what it names", async (fields, expected) => {
    expect(await run(fields)).toEqual({ updated: true });
    expect(subs.updateWebhook).toHaveBeenCalledWith({ id: "w1", actorUserId: "u1", request, ...expected });
  });

  it("reveals the secret without marking it rotated", async () => {
    subs.revealWebhookSecret.mockResolvedValue("whsec_old");
    expect(await run({ intent: "reveal" })).toEqual({ secret: "whsec_old", rotated: false });
    expect(subs.rotateWebhookSecret).not.toHaveBeenCalled();
  });

  it("rotates the secret and returns the new one", async () => {
    subs.rotateWebhookSecret.mockResolvedValue("whsec_new");
    expect(await run({ intent: "rotate" })).toEqual({ secret: "whsec_new", rotated: true });
    expect(subs.rotateWebhookSecret).toHaveBeenCalledWith({ id: "w1", actorUserId: "u1", request });
  });

  it("sends a test event", async () => {
    expect(await run({ intent: "test" })).toEqual({ tested: true });
    expect(subs.sendTestEvent).toHaveBeenCalledWith({ id: "w1", actorUserId: "u1" });
  });

  it("retries a delivery by id, and needs one", async () => {
    expect(await run({ intent: "retry", deliveryId: "d1" })).toEqual({ retried: true });
    expect(subs.retryDelivery).toHaveBeenCalledWith({ deliveryId: "d1", actorUserId: "u1" });
    await expect(run({ intent: "retry" })).rejects.toBeInstanceOf(BadRequestError);
  });

  it("deletes and goes back to Settings, or to Service accounts for an account's webhook", async () => {
    const personal = (await run({ intent: "delete" })) as Response;
    expect(personal.headers.get("Location")).toBe("/settings/developer");
    const account = (await run({ intent: "delete", next: "admin" })) as Response;
    expect(account.headers.get("Location")).toBe("/admin/accounts/service-accounts");
    expect(subs.deleteWebhook).toHaveBeenCalledTimes(2);
  });

  it("refuses an unknown intent", async () => {
    await expect(run({ intent: "nope" })).rejects.toThrow("Unknown action.");
  });
});

describe("loadWebhookDetail", () => {
  const created = new Date("2026-11-20T15:00:00Z");

  it("does not touch anything else when the viewer can't see the webhook", async () => {
    subs.getWebhook.mockRejectedValue(new NotFoundError("Webhook not found."));
    await expect(loadWebhookDetail("w1", "u2")).rejects.toBeInstanceOf(NotFoundError);
    expect(subs.listDeliveries).not.toHaveBeenCalled();
    expect(db.prisma.webhookDelivery.count).not.toHaveBeenCalled();
  });

  it("serialises the webhook and deliveries and counts failures", async () => {
    subs.getWebhook.mockResolvedValue({
      id: "w1",
      name: "Board",
      url: "https://example.dev/hook",
      eventTypes: ["task.status.changed"],
      createdAt: created,
      disabledAt: null,
      disabledReason: null,
      consecutiveFailures: 0,
    });
    subs.listDeliveries.mockResolvedValue([
      {
        id: "d1",
        status: "gave_up",
        attempts: 5,
        lastStatusCode: 503,
        lastError: null,
        durationMs: 40,
        createdAt: created,
        deliveredAt: null,
        event: { id: "e1", type: "task.status.changed", label: "Task status changed", entityType: "Task", entityId: "t1", data: { to: "done" } },
      },
    ]);
    db.prisma.webhookSubscription.findUnique.mockResolvedValue({ serviceAccountId: "sa1" });
    db.prisma.webhookDelivery.count.mockResolvedValueOnce(1284).mockResolvedValueOnce(3);

    const result = await loadWebhookDetail("w1", "u1");

    expect(result.webhook).toMatchObject({ id: "w1", disabled: false, createdAt: created.toISOString() });
    expect(result.ownedByServiceAccount).toBe(true);
    expect(result.counts).toEqual({ total: 1284, failed: 3 });
    expect(result.deliveries[0]).toMatchObject({ id: "d1", eventLabel: "Task status changed", lastStatusCode: 503, data: { to: "done" } });
    expect(db.prisma.webhookDelivery.count).toHaveBeenLastCalledWith({ where: { subscriptionId: "w1", status: "gave_up" } });
    expect(result.configured).toBe(true);
    expect(result.eventGroups.some((g) => g.area === "system")).toBe(false);
  });
});

describe("webhookErrorResponse", () => {
  it("keeps the status of an http error", () => {
    const response = webhookErrorResponse(new BadRequestError("Pick at least one event."));
    expect(response.init?.status).toBe(400);
    expect(response.data).toEqual({ error: "Pick at least one event." });
  });
});
