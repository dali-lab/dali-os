import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {
    webhookSubscription: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    webhookDelivery: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    serviceAccount: { findUnique: vi.fn() },
    dALIMember: { findMany: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
  isAdmin: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  logAuditEvent: vi.fn(),
  emit: vi.fn(),
  withEvents: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.db }));
vi.mock("~/lib/roles", () => ({ isAdmin: h.isAdmin, isLabMemberOrAlum: h.isLabMemberOrAlum }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: h.logAuditEvent }));
vi.mock("~/lib/events/emit.server", () => ({
  emit: h.emit,
  withEvents: h.withEvents,
  memberActor: (userId: string) => ({ kind: "member", userId }),
  serviceActor: (userId: string) => ({ kind: "service", userId }),
}));

import { _resetForTests } from "~/lib/rate-limit";
import { webhookSecretBox } from "../secret.server";
import {
  MAX_WEBHOOKS_PER_OWNER,
  createWebhook,
  deleteWebhook,
  disableWebhooksOfOffboardedMembers,
  listDeliveries,
  listWebhooks,
  normalizeEventTypes,
  retryDelivery,
  TEST_EVENT_LIMIT,
  revealWebhookSecret,
  rotateWebhookSecret,
  sendTestEvent,
  updateWebhook,
} from "../subscriptions.server";

const db = h.db;
const USER = { kind: "user" as const, userId: "u1" };
const ACCOUNT = { kind: "serviceAccount" as const, serviceAccountId: "sa1" };
const base = { owner: USER, actorUserId: "u1", name: "Hook", url: "https://hooks.example.com/dali", eventTypes: ["task.status.changed"] };

const stored = (over: Record<string, unknown> = {}) => ({
  id: "w1",
  name: "Hook",
  url: "https://hooks.example.com/dali",
  eventTypes: ["task.status.changed"],
  createdAt: new Date(),
  disabledAt: null,
  disabledReason: null,
  consecutiveFailures: 0,
  secretEnc: "",
  userId: "u1",
  serviceAccountId: null,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  _resetForTests();
  process.env.WEBHOOK_SECRET_KEY = "d".repeat(64);
  delete process.env.WEBHOOKS_ALLOW_LOCAL;
  h.isAdmin.mockResolvedValue(false);
  h.isLabMemberOrAlum.mockResolvedValue(true);
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.$executeRaw.mockResolvedValue(0);
  db.webhookSubscription.count.mockResolvedValue(0);
  db.webhookSubscription.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => stored(data));
  h.withEvents.mockImplementation((fn: (tx: unknown) => unknown) => fn("tx"));
});

describe("normalizeEventTypes", () => {
  it("sorts, trims and dedupes registered types", () => {
    expect(normalizeEventTypes([" task.status.changed", "task.status.changed", "webhook.test"])).toEqual(["task.status.changed", "webhook.test"]);
  });

  it("refuses an empty list and unknown types, naming them", () => {
    expect(() => normalizeEventTypes([])).toThrow(/at least one/);
    expect(() => normalizeEventTypes(["task.status.changed", "made.up", "nope"])).toThrow(/made\.up, nope/);
  });
});

describe("createWebhook", () => {
  it("stores the signing secret encrypted and returns it once", async () => {
    const { webhook, secret } = await createWebhook(base);
    const data = db.webhookSubscription.create.mock.calls[0][0].data;
    expect(secret).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    expect(data.secretEnc).not.toContain(secret);
    expect(webhookSecretBox.decrypt(data.secretEnc)).toBe(secret);
    expect(data).toMatchObject({ userId: "u1", createdById: "u1", name: "Hook", eventTypes: ["task.status.changed"] });
    expect(JSON.stringify(webhook)).not.toContain(secret);
    expect("secretEnc" in webhook).toBe(false);
  });

  it("audits the creation without the secret", async () => {
    const { secret } = await createWebhook(base);
    expect(h.logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "webhook.create", userId: "u1", targetId: "w1" }));
    expect(JSON.stringify(h.logAuditEvent.mock.calls)).not.toContain(secret);
  });

  it.each([["http://hooks.example.com/x"], ["https://127.0.0.1/x"], ["https://localhost/x"], ["nope"]])("refuses the URL %s", async (url) => {
    await expect(createWebhook({ ...base, url })).rejects.toMatchObject({ status: 400 });
    expect(db.webhookSubscription.create).not.toHaveBeenCalled();
  });

  it("allows http://localhost only with WEBHOOKS_ALLOW_LOCAL=1", async () => {
    await expect(createWebhook({ ...base, url: "http://localhost:4000/hook" })).rejects.toMatchObject({ status: 400 });
    process.env.WEBHOOKS_ALLOW_LOCAL = "1";
    await expect(createWebhook({ ...base, url: "http://localhost:4000/hook" })).resolves.toBeTruthy();
  });

  it("validates event types against the registry", async () => {
    await expect(createWebhook({ ...base, eventTypes: ["made.up"] })).rejects.toMatchObject({ status: 400 });
    await expect(createWebhook({ ...base, eventTypes: [] })).rejects.toMatchObject({ status: 400 });
  });

  it("needs a name", async () => {
    await expect(createWebhook({ ...base, name: "  " })).rejects.toMatchObject({ status: 400 });
  });

  it("refuses when no signing key is configured", async () => {
    delete process.env.WEBHOOK_SECRET_KEY;
    await expect(createWebhook(base)).rejects.toMatchObject({ status: 409 });
  });

  it(`allows ${MAX_WEBHOOKS_PER_OWNER} webhooks per owner and refuses another`, async () => {
    db.webhookSubscription.count.mockResolvedValue(MAX_WEBHOOKS_PER_OWNER - 1);
    await expect(createWebhook(base)).resolves.toBeTruthy();
    db.webhookSubscription.count.mockResolvedValue(MAX_WEBHOOKS_PER_OWNER);
    await expect(createWebhook(base)).rejects.toMatchObject({ status: 409 });
  });

  it("only lets members and alumni create their own", async () => {
    h.isLabMemberOrAlum.mockResolvedValue(false);
    await expect(createWebhook(base)).rejects.toMatchObject({ status: 403 });
    h.isLabMemberOrAlum.mockResolvedValue(true);
    await expect(createWebhook({ ...base, actorUserId: "u2" })).rejects.toMatchObject({ status: 403 });
  });

  describe("service accounts", () => {
    const sa = { ...base, owner: ACCOUNT, actorUserId: "admin1" };
    beforeEach(() => {
      h.isAdmin.mockResolvedValue(true);
      db.serviceAccount.findUnique.mockResolvedValue({ policy: "member_read", disabledAt: null });
    });

    it("lets admins create one owned by the account", async () => {
      await createWebhook(sa);
      expect(db.webhookSubscription.create.mock.calls[0][0].data).toMatchObject({ serviceAccountId: "sa1", createdById: "admin1" });
      expect(db.webhookSubscription.create.mock.calls[0][0].data.userId).toBeUndefined();
    });

    it("refuses non-admins, missing and turned-off accounts, and public_site accounts", async () => {
      h.isAdmin.mockResolvedValue(false);
      await expect(createWebhook(sa)).rejects.toMatchObject({ status: 403 });
      h.isAdmin.mockResolvedValue(true);
      db.serviceAccount.findUnique.mockResolvedValueOnce(null);
      await expect(createWebhook(sa)).rejects.toMatchObject({ status: 404 });
      db.serviceAccount.findUnique.mockResolvedValueOnce({ policy: "member_read", disabledAt: new Date() });
      await expect(createWebhook(sa)).rejects.toMatchObject({ status: 409 });
      db.serviceAccount.findUnique.mockResolvedValueOnce({ policy: "public_site", disabledAt: null });
      await expect(createWebhook(sa)).rejects.toMatchObject({ status: 400 });
    });
  });
});

describe("managing an existing webhook", () => {
  beforeEach(() => db.webhookSubscription.findUnique.mockResolvedValue(stored()));

  it("hides another member's webhook as not found, for every action", async () => {
    const other = { actorUserId: "u2" };
    await expect(updateWebhook({ id: "w1", name: "x", ...other })).rejects.toMatchObject({ status: 404 });
    await expect(deleteWebhook({ id: "w1", ...other })).rejects.toMatchObject({ status: 404 });
    await expect(revealWebhookSecret({ id: "w1", ...other })).rejects.toMatchObject({ status: 404 });
    await expect(rotateWebhookSecret({ id: "w1", ...other })).rejects.toMatchObject({ status: 404 });
    await expect(sendTestEvent({ id: "w1", ...other })).rejects.toMatchObject({ status: 404 });
    await expect(listDeliveries({ id: "w1", ...other })).rejects.toMatchObject({ status: 404 });
  });

  it("leaves service account webhooks to admins", async () => {
    db.webhookSubscription.findUnique.mockResolvedValue(stored({ userId: null, serviceAccountId: "sa1" }));
    await expect(deleteWebhook({ id: "w1", actorUserId: "u1" })).rejects.toMatchObject({ status: 404 });
    h.isAdmin.mockResolvedValue(true);
    await expect(deleteWebhook({ id: "w1", actorUserId: "admin1" })).resolves.toBeUndefined();
  });

  it("updates the fields given, validates them, and audits which changed", async () => {
    await updateWebhook({ id: "w1", actorUserId: "u1", name: "Renamed", url: "https://b.example.com/x", eventTypes: ["webhook.test"] });
    expect(db.webhookSubscription.update.mock.calls[0][0].data).toEqual({ name: "Renamed", url: "https://b.example.com/x", eventTypes: ["webhook.test"] });
    expect(h.logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "webhook.update", metadata: { changed: ["name", "url", "eventTypes"] } }));
    await expect(updateWebhook({ id: "w1", actorUserId: "u1", url: "http://insecure.example.com" })).rejects.toMatchObject({ status: 400 });
  });

  it("turns a webhook off manually and back on, clearing the failure count", async () => {
    await updateWebhook({ id: "w1", actorUserId: "u1", enabled: false });
    expect(db.webhookSubscription.update.mock.calls[0][0].data).toMatchObject({ disabledReason: "manual", disabledAt: expect.any(Date) });
    db.webhookSubscription.findUnique.mockResolvedValue(stored({ disabledAt: new Date(), disabledReason: "failures", consecutiveFailures: 20 }));
    await updateWebhook({ id: "w1", actorUserId: "u1", enabled: true });
    expect(db.webhookSubscription.update.mock.calls[1][0].data).toEqual({ disabledAt: null, disabledReason: null, consecutiveFailures: 0 });
  });

  it("will not turn a webhook back on for an owner who left", async () => {
    db.webhookSubscription.findUnique.mockResolvedValue(stored({ disabledAt: new Date(), disabledReason: "owner_offboarded" }));
    h.isLabMemberOrAlum.mockResolvedValue(false);
    await expect(updateWebhook({ id: "w1", actorUserId: "u1", enabled: true })).rejects.toMatchObject({ status: 409 });
  });

  it("will not turn a service account's webhook back on while the account is turned off", async () => {
    h.isAdmin.mockResolvedValue(true);
    db.webhookSubscription.findUnique.mockResolvedValue(stored({ userId: null, serviceAccountId: "sa1", disabledAt: new Date(), disabledReason: "account_disabled" }));
    db.serviceAccount.findUnique.mockResolvedValue({ disabledAt: new Date() });
    await expect(updateWebhook({ id: "w1", actorUserId: "admin1", enabled: true })).rejects.toMatchObject({ status: 409 });
    expect(db.webhookSubscription.update).not.toHaveBeenCalled();
    db.serviceAccount.findUnique.mockResolvedValue({ disabledAt: null });
    await updateWebhook({ id: "w1", actorUserId: "admin1", enabled: true });
    expect(db.webhookSubscription.update).toHaveBeenCalled();
  });

  it("writes nothing when nothing changed", async () => {
    await updateWebhook({ id: "w1", actorUserId: "u1" });
    expect(db.webhookSubscription.update).not.toHaveBeenCalled();
    expect(h.logAuditEvent).not.toHaveBeenCalled();
  });

  it("deletes and audits", async () => {
    await deleteWebhook({ id: "w1", actorUserId: "u1" });
    expect(db.webhookSubscription.delete).toHaveBeenCalledWith({ where: { id: "w1" } });
    expect(h.logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "webhook.delete", targetId: "w1" }));
  });

  it("reveals the secret and audits the reveal without logging it", async () => {
    const secret = "whsec_revealme";
    db.webhookSubscription.findUnique.mockResolvedValue(stored({ secretEnc: webhookSecretBox.encrypt(secret) }));
    expect(await revealWebhookSecret({ id: "w1", actorUserId: "u1" })).toBe(secret);
    expect(h.logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "webhook.secret.reveal", userId: "u1", targetId: "w1" }));
    expect(JSON.stringify(h.logAuditEvent.mock.calls)).not.toContain(secret);
  });

  it("rotates to a new encrypted secret and audits it", async () => {
    const secret = await rotateWebhookSecret({ id: "w1", actorUserId: "u1" });
    expect(secret).toMatch(/^whsec_/);
    const { secretEnc } = db.webhookSubscription.update.mock.calls[0][0].data;
    expect(webhookSecretBox.decrypt(secretEnc)).toBe(secret);
    expect(h.logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "webhook.secret.rotate" }));
    expect(JSON.stringify(h.logAuditEvent.mock.calls)).not.toContain(secret);
  });

  describe("send test event", () => {
    it("emits webhook.test for this subscription, attributed to its member owner", async () => {
      await sendTestEvent({ id: "w1", actorUserId: "u1" });
      expect(h.emit).toHaveBeenCalledExactlyOnceWith("tx", {
        type: "webhook.test",
        entityId: "w1",
        actor: { kind: "member", userId: "u1" },
        data: {},
      });
    });

    it("attributes a service account webhook's test to the account's user", async () => {
      db.webhookSubscription.findUnique.mockResolvedValue(stored({ userId: null, serviceAccountId: "sa1" }));
      db.serviceAccount.findUnique.mockResolvedValue({ userId: "svc1" });
      h.isAdmin.mockResolvedValue(true);
      await sendTestEvent({ id: "w1", actorUserId: "admin1" });
      expect(h.emit.mock.calls[0][1].actor).toEqual({ kind: "service", userId: "svc1" });
    });

    it("allows five tests a minute per webhook, then answers 429", async () => {
      for (let i = 0; i < TEST_EVENT_LIMIT.max; i++) await sendTestEvent({ id: "w1", actorUserId: "u1" });
      await expect(sendTestEvent({ id: "w1", actorUserId: "u1" })).rejects.toMatchObject({ status: 429 });
      db.webhookSubscription.findUnique.mockResolvedValue(stored({ id: "w2" }));
      await sendTestEvent({ id: "w2", actorUserId: "u1" });
      expect(h.emit).toHaveBeenCalledTimes(TEST_EVENT_LIMIT.max + 1);
    });

    it("refuses while the webhook is turned off", async () => {
      db.webhookSubscription.findUnique.mockResolvedValue(stored({ disabledAt: new Date() }));
      await expect(sendTestEvent({ id: "w1", actorUserId: "u1" })).rejects.toMatchObject({ status: 409 });
      expect(h.emit).not.toHaveBeenCalled();
    });
  });
});

describe("deliveries", () => {
  beforeEach(() => db.webhookSubscription.findUnique.mockResolvedValue(stored()));

  it("lists recent deliveries with the event label, entity and data but no secret", async () => {
    db.webhookDelivery.findMany.mockResolvedValue([
      {
        id: "d1",
        status: "failed",
        attempts: 2,
        nextAttemptAt: new Date(),
        lastStatusCode: 500,
        lastError: "The receiver answered 500.",
        durationMs: 40,
        deliveredAt: null,
        createdAt: new Date(),
        event: { id: "e1", type: "task.status.changed", entityType: "Task", entityId: "t1", data: { to: "Done" } },
      },
    ]);
    const [row] = await listDeliveries({ id: "w1", actorUserId: "u1", limit: 999 });
    expect(db.webhookDelivery.findMany.mock.calls[0][0]).toMatchObject({ where: { subscriptionId: "w1" }, take: 200 });
    expect(row!.event).toMatchObject({ label: "Task status changed", entityType: "Task", entityId: "t1", data: { to: "Done" } });
  });

  it("re-queues one delivery from the start, only when it is not in flight", async () => {
    db.webhookDelivery.findUnique.mockResolvedValue({ id: "d1", status: "gave_up", subscriptionId: "w1" });
    db.webhookDelivery.updateMany.mockResolvedValue({ count: 1 });
    await retryDelivery({ deliveryId: "d1", actorUserId: "u1" });
    expect(db.webhookDelivery.updateMany).toHaveBeenCalledWith({
      where: {
        id: "d1",
        status: { not: "delivered" },
        OR: [{ status: "gave_up" }, { nextAttemptAt: { lte: expect.any(Date) } }, { nextAttemptAt: { gt: expect.any(Date) } }],
      },
      data: { status: "pending", attempts: 0, nextAttemptAt: expect.any(Date) },
    });
  });

  it("refuses to retry a delivery that is being sent", async () => {
    db.webhookDelivery.findUnique.mockResolvedValue({ id: "d1", status: "pending", subscriptionId: "w1" });
    db.webhookDelivery.updateMany.mockResolvedValue({ count: 0 });
    await expect(retryDelivery({ deliveryId: "d1", actorUserId: "u1" })).rejects.toMatchObject({ status: 409 });
  });

  it("refuses to retry a delivered one, one on a turned-off webhook, an unknown one, or someone else's", async () => {
    db.webhookDelivery.findUnique.mockResolvedValue({ id: "d1", status: "delivered", subscriptionId: "w1" });
    await expect(retryDelivery({ deliveryId: "d1", actorUserId: "u1" })).rejects.toMatchObject({ status: 409 });
    db.webhookDelivery.findUnique.mockResolvedValue({ id: "d1", status: "failed", subscriptionId: "w1" });
    db.webhookSubscription.findUnique.mockResolvedValue(stored({ disabledAt: new Date() }));
    await expect(retryDelivery({ deliveryId: "d1", actorUserId: "u1" })).rejects.toMatchObject({ status: 409 });
    db.webhookDelivery.findUnique.mockResolvedValue(null);
    await expect(retryDelivery({ deliveryId: "x", actorUserId: "u1" })).rejects.toMatchObject({ status: 404 });
    db.webhookDelivery.findUnique.mockResolvedValue({ id: "d1", status: "failed", subscriptionId: "w1" });
    db.webhookSubscription.findUnique.mockResolvedValue(stored());
    await expect(retryDelivery({ deliveryId: "d1", actorUserId: "u2" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("listWebhooks", () => {
  it("lists an owner's webhooks with the latest delivery and no secret", async () => {
    db.webhookSubscription.findMany.mockResolvedValue([{ ...stored(), deliveries: [{ status: "delivered", createdAt: new Date("2026-12-01") }] }]);
    const [row] = await listWebhooks(USER, "u1");
    expect(row).toMatchObject({ id: "w1", lastDelivery: { status: "delivered" } });
    expect("secretEnc" in row!).toBe(false);
  });

  it("is private to the owner, and to admins for service accounts", async () => {
    await expect(listWebhooks(USER, "u2")).rejects.toMatchObject({ status: 403 });
    await expect(listWebhooks(ACCOUNT, "u1")).rejects.toMatchObject({ status: 403 });
  });
});

describe("off-boarding", () => {
  it("turns off webhooks whose member owner has no member row", async () => {
    db.webhookSubscription.findMany.mockResolvedValue([{ id: "w1", userId: "gone" }, { id: "w2", userId: "u1" }]);
    db.dALIMember.findMany.mockResolvedValue([{ userId: "u1" }]);
    db.webhookSubscription.updateMany.mockResolvedValue({ count: 1 });
    expect(await disableWebhooksOfOffboardedMembers()).toBe(1);
    expect(db.webhookSubscription.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["w1"] }, disabledAt: null },
      data: { disabledAt: expect.any(Date), disabledReason: "owner_offboarded" },
    });
  });

  it("looks only at enabled member-owned webhooks and does nothing when everyone is still a member", async () => {
    db.webhookSubscription.findMany.mockResolvedValue([{ id: "w2", userId: "u1" }]);
    db.dALIMember.findMany.mockResolvedValue([{ userId: "u1" }]);
    expect(await disableWebhooksOfOffboardedMembers()).toBe(0);
    expect(db.webhookSubscription.findMany.mock.calls[0][0].where).toEqual({ disabledAt: null, userId: { not: null } });
    expect(db.webhookSubscription.updateMany).not.toHaveBeenCalled();
  });
});
