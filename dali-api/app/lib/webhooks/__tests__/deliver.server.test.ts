import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {
    $queryRaw: vi.fn(),
    webhookDelivery: { findMany: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    webhookSubscription: { update: vi.fn(), updateMany: vi.fn() },
    serviceAccount: { findUnique: vi.fn() },
  },
  postJson: vi.fn(),
  notify: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.db }));
vi.mock("../http.server", () => ({ postJson: h.postJson }));
vi.mock("~/lib/notify.server", () => ({ notify: h.notify }));

import { createHmac } from "node:crypto";
import { jobFailures, type JobFailures } from "~/lib/job-failures.server";
import { webhookSecretBox } from "../secret.server";
import {
  CLAIM_LEASE_MS,
  DELIVERY_CONCURRENCY,
  DISABLE_AFTER_FAILURES,
  RUN_WALL_BUDGET_MS,
  claimDeliveries,
  deliverOne,
  pruneDeliveries,
  runDeliveryPass,
  webhookDeliverySkipReason,
  type ClaimedDelivery,
  DELIVERED_WRITE_RETRY_MS,
} from "../deliver.server";

const NOW = new Date("2026-12-04T12:00:00Z");
const SECRET = "whsec_test";

function delivery(over: Partial<ClaimedDelivery> = {}, sub: Partial<ClaimedDelivery["subscription"]> = {}): ClaimedDelivery {
  return {
    id: "d1",
    attempts: 0,
    event: {
      id: "evt1",
      type: "task.status.changed",
      entityType: "Task",
      entityId: "t1",
      actorId: "u9",
      actorKind: "member",
      data: { to: "Done" },
      occurredAt: new Date("2026-12-04T11:59:00Z"),
      position: 18342n,
    },
    subscription: { id: "s1", url: "https://hooks.example.com/dali", secretEnc: webhookSecretBox.encrypt(SECRET), userId: "u1", serviceAccountId: null, name: "Standup bot", ...sub },
    ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  process.env.WEBHOOK_SECRET_KEY = "e".repeat(64);
  process.env.WEBHOOKS_DELIVER = "1";
  delete process.env.DALI_APP_ENV;
  h.postJson.mockResolvedValue({ status: 200, error: null, durationMs: 12 });
  h.db.webhookSubscription.update.mockResolvedValue({ consecutiveFailures: 1 });
  h.db.webhookSubscription.updateMany.mockResolvedValue({ count: 1 });
});

describe("deliverOne request", () => {
  it("posts the serialized event with the event, delivery and signature headers", async () => {
    await deliverOne(delivery(), NOW);
    const call = h.postJson.mock.calls[0]![0];
    const body = JSON.parse(call.body);
    expect(call.url).toBe("https://hooks.example.com/dali");
    expect(body).toEqual({
      id: "evt1",
      type: "task.status.changed",
      occurredAt: "2026-12-04T11:59:00.000Z",
      actor: { kind: "member", id: "u9" },
      entity: { type: "Task", id: "t1" },
      data: { to: "Done" },
      position: "18342",
      version: 1,
    });
    expect(call.headers).toMatchObject({
      "Content-Type": "application/json",
      "DALI-Event": "task.status.changed",
      "DALI-Delivery": "d1",
    });
    const t = String(Math.floor(NOW.getTime() / 1000));
    expect(call.headers["DALI-Signature"]).toBe(`t=${t},v1=${createHmac("sha256", SECRET).update(`${t}.${call.body}`).digest("hex")}`);
  });

  it("never puts the secret in a header or body", async () => {
    await deliverOne(delivery(), NOW);
    expect(JSON.stringify(h.postJson.mock.calls)).not.toContain(SECRET);
  });
});

describe("deliverOne outcome", () => {
  it.each([[200], [201], [204], [299]])("marks a %i delivered and resets the failure count", async (status) => {
    h.postJson.mockResolvedValue({ status, error: null, durationMs: 30 });
    expect(await deliverOne(delivery({ attempts: 2 }), NOW)).toBe("delivered");
    expect(h.db.webhookDelivery.update).toHaveBeenCalledWith({
      where: { id: "d1" },
      data: { status: "delivered", attempts: 3, lastStatusCode: status, lastError: null, durationMs: 30, deliveredAt: expect.any(Date) },
    });
    expect(h.db.webhookSubscription.updateMany).toHaveBeenCalledWith({ where: { id: "s1", consecutiveFailures: { gt: 0 } }, data: { consecutiveFailures: 0 } });
  });

  it.each([[301], [302], [307], [400], [404], [500], [503]])("treats %i as a failure", async (status) => {
    h.postJson.mockResolvedValue({ status, error: null, durationMs: 5 });
    expect(await deliverOne(delivery(), NOW)).toBe("failed");
    expect(h.db.webhookDelivery.update.mock.calls[0]![0].data).toMatchObject({ status: "failed", lastStatusCode: status, attempts: 1 });
  });

  it("says a redirect was a redirect", async () => {
    h.postJson.mockResolvedValue({ status: 302, error: null, durationMs: 5 });
    await deliverOne(delivery(), NOW);
    expect(h.db.webhookDelivery.update.mock.calls[0]![0].data.lastError).toMatch(/redirect/);
  });

  it("records a network error with no status code", async () => {
    h.postJson.mockResolvedValue({ status: null, error: "Timed out after 10s", durationMs: 10_000 });
    await deliverOne(delivery(), NOW);
    expect(h.db.webhookDelivery.update.mock.calls[0]![0].data).toMatchObject({ status: "failed", lastStatusCode: null, lastError: "Timed out after 10s" });
  });

  it.each([
    [0, 60_000],
    [1, 5 * 60_000],
    [2, 30 * 60_000],
    [3, 2 * 3_600_000],
    [4, 8 * 3_600_000],
  ])("after failed attempt %i schedules the next one %i ms out", async (before, delay) => {
    h.postJson.mockResolvedValue({ status: 500, error: null, durationMs: 5 });
    expect(await deliverOne(delivery({ attempts: before }), NOW)).toBe("failed");
    expect(h.db.webhookDelivery.update.mock.calls[0]![0].data.nextAttemptAt).toEqual(new Date(NOW.getTime() + delay));
  });

  it("gives up after the sixth failed attempt", async () => {
    h.postJson.mockResolvedValue({ status: 500, error: null, durationMs: 5 });
    expect(await deliverOne(delivery({ attempts: 5 }), NOW)).toBe("gave_up");
    expect(h.db.webhookDelivery.update.mock.calls[0]![0].data).toMatchObject({ status: "gave_up", attempts: 6 });
  });

  it("counts the attempt and backs off with a clear error, but counts nothing against the receiver, when the secret can't be decrypted", async () => {
    expect(await deliverOne(delivery({ attempts: 2 }, { secretEnc: "garbage" }), NOW)).toBe("secret_unreadable");
    expect(h.postJson).not.toHaveBeenCalled();
    expect(h.db.webhookDelivery.update).toHaveBeenCalledWith({
      where: { id: "d1" },
      data: {
        status: "failed",
        attempts: 3,
        lastError: expect.stringContaining("WEBHOOK_SECRET_KEY"),
        nextAttemptAt: new Date(NOW.getTime() + 30 * 60_000),
      },
    });
    expect(h.db.webhookSubscription.update).not.toHaveBeenCalled();
    expect(h.db.webhookSubscription.updateMany).not.toHaveBeenCalled();
  });

  it("gives up on a delivery whose secret stays unreadable through every retry", async () => {
    expect(await deliverOne(delivery({ attempts: 5 }, { secretEnc: "garbage" }), NOW)).toBe("secret_unreadable");
    expect(h.db.webhookDelivery.update.mock.calls[0]![0].data).toMatchObject({ status: "gave_up", attempts: 6 });
    expect(h.db.webhookSubscription.updateMany).not.toHaveBeenCalled();
  });
});

describe("consecutive failures", () => {
  beforeEach(() => h.postJson.mockResolvedValue({ status: 500, error: null, durationMs: 5 }));

  it("counts each failed delivery", async () => {
    await deliverOne(delivery(), NOW);
    expect(h.db.webhookSubscription.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { consecutiveFailures: { increment: 1 } },
      select: { consecutiveFailures: true },
    });
    expect(h.db.webhookSubscription.updateMany).not.toHaveBeenCalled();
  });

  it(`turns the subscription off at ${DISABLE_AFTER_FAILURES} and tells its member owner`, async () => {
    h.db.webhookSubscription.update.mockResolvedValue({ consecutiveFailures: DISABLE_AFTER_FAILURES });
    await deliverOne(delivery(), NOW);
    expect(h.db.webhookSubscription.updateMany).toHaveBeenCalledWith({
      where: { id: "s1", disabledAt: null },
      data: { disabledAt: expect.any(Date), disabledReason: "failures" },
    });
    expect(h.notify).toHaveBeenCalledWith({
      eventType: "webhook.disabled",
      message: { vars: { itemTitle: "Standup bot" }, link: "/settings/developer/webhooks/s1" },
      recipients: [{ userId: "u1" }],
    });
  });

  it("does not turn it off at nineteen", async () => {
    h.db.webhookSubscription.update.mockResolvedValue({ consecutiveFailures: DISABLE_AFTER_FAILURES - 1 });
    await deliverOne(delivery(), NOW);
    expect(h.db.webhookSubscription.updateMany).not.toHaveBeenCalled();
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("notifies once, even when a parallel delivery got there first", async () => {
    h.db.webhookSubscription.update.mockResolvedValue({ consecutiveFailures: DISABLE_AFTER_FAILURES + 1 });
    h.db.webhookSubscription.updateMany.mockResolvedValue({ count: 0 });
    await deliverOne(delivery(), NOW);
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("tells a service account's responsible member", async () => {
    h.db.webhookSubscription.update.mockResolvedValue({ consecutiveFailures: DISABLE_AFTER_FAILURES });
    h.db.serviceAccount.findUnique.mockResolvedValue({ responsibleUserId: "u7" });
    await deliverOne(delivery({}, { userId: null, serviceAccountId: "sa1" }), NOW);
    expect(h.notify.mock.calls[0]![0].recipients).toEqual([{ userId: "u7" }]);
  });
});

describe("claimDeliveries", () => {
  it("claims due rows under SKIP LOCKED and pushes their next attempt out as a lease", async () => {
    h.db.$queryRaw.mockResolvedValue([{ id: "d1" }]);
    h.db.webhookDelivery.findMany.mockResolvedValue([{ id: "d1", attempts: 1, event: { id: "evt1" }, subscription: { id: "s1" } }]);
    const rows = await claimDeliveries(8, NOW);
    const [strings, ...values] = h.db.$queryRaw.mock.calls[0]!;
    expect(strings.join("?")).toMatch(/FOR UPDATE OF d SKIP LOCKED/);
    expect(strings.join("?")).toMatch(/'pending', 'failed'/);
    expect(strings.join("?")).toMatch(/s\."disabledAt" IS NULL/);
    expect(strings.join("?")).toMatch(/JOIN "ServiceAccount" sa/);
    expect(strings.join("?")).toMatch(/sa\."disabledAt" IS NULL/);
    expect(values).toEqual([NOW, 8, new Date(NOW.getTime() + CLAIM_LEASE_MS)]);
    expect(rows).toEqual([{ id: "d1", attempts: 1, event: { id: "evt1" }, subscription: { id: "s1" } }]);
  });

  it("returns nothing, and loads nothing, when nothing is due", async () => {
    h.db.$queryRaw.mockResolvedValue([]);
    expect(await claimDeliveries(8, NOW)).toEqual([]);
    expect(h.db.webhookDelivery.findMany).not.toHaveBeenCalled();
  });
});

describe("runDeliveryPass", () => {
  let failures: JobFailures;
  beforeEach(() => {
    failures = jobFailures("webhook-deliver");
  });
  const claimed = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `d${from + i}` }));

  function feed(batches: { id: string }[][]) {
    h.db.$queryRaw.mockImplementation(async () => batches.shift() ?? []);
    h.db.webhookDelivery.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.map((id) => ({ id, attempts: 0, event: delivery().event, subscription: delivery().subscription })),
    );
  }

  it("claims nothing when the signing key is not configured", async () => {
    delete process.env.WEBHOOK_SECRET_KEY;
    expect((await runDeliveryPass({ maxPerRun: 100, failures })).claimed).toBe(0);
    expect(h.db.$queryRaw).not.toHaveBeenCalled();
  });

  it("claims nothing outside prod unless WEBHOOKS_DELIVER=1", async () => {
    delete process.env.WEBHOOKS_DELIVER;
    for (const env of ["dev", "staging"]) {
      process.env.DALI_APP_ENV = env;
      expect((await runDeliveryPass({ maxPerRun: 100, failures })).claimed).toBe(0);
    }
    expect(h.db.$queryRaw).not.toHaveBeenCalled();
  });

  it("delivers in prod without the override", async () => {
    delete process.env.WEBHOOKS_DELIVER;
    process.env.DALI_APP_ENV = "prod";
    h.db.$queryRaw.mockResolvedValue([]);
    await runDeliveryPass({ maxPerRun: 100, failures });
    expect(h.db.$queryRaw).toHaveBeenCalled();
  });

  it("claims at most eight at a time", async () => {
    feed([claimed(8), claimed(8, 8), claimed(3, 16)]);
    const sizes: number[] = [];
    h.db.$queryRaw.mockImplementation(async (_s: unknown, _now: unknown, limit: number) => {
      sizes.push(limit);
      return sizes.length === 1 ? claimed(8) : sizes.length === 2 ? claimed(3, 8) : [];
    });
    expect(await runDeliveryPass({ maxPerRun: 100, failures })).toEqual({ claimed: 11, delivered: 11, receiverFailed: 0, gaveUp: 0 });
    expect(sizes).toEqual([DELIVERY_CONCURRENCY, DELIVERY_CONCURRENCY, DELIVERY_CONCURRENCY]);
    expect(h.postJson).toHaveBeenCalledTimes(11);
  });

  it("posts a claimed batch in parallel", async () => {
    feed([claimed(8)]);
    let inFlight = 0;
    let peak = 0;
    h.postJson.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return { status: 200, error: null, durationMs: 5 };
    });
    await runDeliveryPass({ maxPerRun: 100, failures });
    expect(peak).toBe(8);
  });

  it("stops at the per-run cap, shrinking the last claim to fit", async () => {
    const sizes: number[] = [];
    h.db.$queryRaw.mockImplementation(async (_s: unknown, _now: unknown, limit: number) => {
      sizes.push(limit);
      return claimed(limit, sizes.length * 100);
    });
    h.db.webhookDelivery.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.map((id) => ({ id, attempts: 0, event: delivery().event, subscription: delivery().subscription })),
    );
    expect((await runDeliveryPass({ maxPerRun: 20, failures })).claimed).toBe(20);
    expect(sizes).toEqual([8, 8, 4]);
  });

  it("stops claiming once the three-minute wall budget is spent", async () => {
    let t = 1_000_000;
    h.db.$queryRaw.mockImplementation(async () => {
      t += RUN_WALL_BUDGET_MS / 2;
      return claimed(1, t);
    });
    h.db.webhookDelivery.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.map((id) => ({ id, attempts: 0, event: delivery().event, subscription: delivery().subscription })),
    );
    const done = await runDeliveryPass({ maxPerRun: 1000, failures, now: () => t });
    expect(done.claimed).toBe(2);
  });

  it("keeps going when one delivery's bookkeeping keeps failing, and records it as a failure", async () => {
    vi.useFakeTimers();
    feed([claimed(3)]);
    h.db.webhookDelivery.update.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === "d0") throw new Error("db down");
      return {};
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const pass = runDeliveryPass({ maxPerRun: 10, failures, now: () => 0 });
    await vi.runAllTimersAsync();
    expect(await pass).toEqual({ claimed: 3, delivered: 2, receiverFailed: 0, gaveUp: 0 });
    expect(failures.result()).toEqual({ failed: 1, errors: ["delivery d0: db down"] });
    expect(h.db.webhookDelivery.update.mock.calls.filter((call) => (call[0] as { where: { id: string } }).where.id === "d0")).toHaveLength(
      DELIVERED_WRITE_RETRY_MS.length + 1,
    );
    spy.mockRestore();
    vi.useRealTimers();
  });

  it("retries marking a sent delivery delivered, so a brief database blip doesn't send it again", async () => {
    vi.useFakeTimers();
    feed([claimed(1)]);
    h.db.webhookDelivery.update.mockRejectedValueOnce(new Error("db blip")).mockResolvedValue({});
    const pass = runDeliveryPass({ maxPerRun: 10, failures, now: () => 0 });
    await vi.runAllTimersAsync();
    expect(await pass).toEqual({ claimed: 1, delivered: 1, receiverFailed: 0, gaveUp: 0 });
    expect(failures.result()).toEqual({ failed: 0, errors: [] });
    expect(h.postJson).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("still counts a delivery as delivered when resetting the subscription's failure count fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    h.db.webhookSubscription.updateMany.mockRejectedValueOnce(new Error("db blip"));
    expect(await deliverOne(delivery({ attempts: 2 }), NOW)).toBe("delivered");
    spy.mockRestore();
  });

  it("tallies receiver failures and give-ups apart from deliveries", async () => {
    feed([claimed(3)]);
    h.postJson
      .mockResolvedValueOnce({ status: 200, error: null, durationMs: 5 })
      .mockResolvedValueOnce({ status: 500, error: null, durationMs: 5 })
      .mockResolvedValueOnce({ status: null, error: "Timed out", durationMs: 5 });
    h.db.webhookDelivery.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.map((id, i) => ({ id, attempts: i === 2 ? 5 : 0, event: delivery().event, subscription: delivery().subscription })),
    );
    expect(await runDeliveryPass({ maxPerRun: 10, failures })).toEqual({ claimed: 3, delivered: 1, receiverFailed: 1, gaveUp: 1 });
    expect(failures.count).toBe(0);
  });

  it("records a delivery whose secret can't be read as a failure", async () => {
    feed([claimed(1)]);
    h.db.webhookDelivery.findMany.mockResolvedValue([
      { id: "d0", attempts: 0, event: delivery().event, subscription: delivery({}, { secretEnc: "garbage" }).subscription },
    ]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runDeliveryPass({ maxPerRun: 10, failures })).toEqual({ claimed: 1, delivered: 0, receiverFailed: 0, gaveUp: 0 });
    expect(failures.result().errors).toEqual([expect.stringMatching(/^delivery d0: The signing secret could not be read/)]);
  });
});

describe("webhookDeliverySkipReason", () => {
  it("is null when delivery is on and the key is set", () => {
    expect(webhookDeliverySkipReason()).toBeNull();
  });
});

describe("pruneDeliveries", () => {
  it("deletes deliveries older than the retention window", async () => {
    h.db.webhookDelivery.deleteMany.mockResolvedValue({ count: 4 });
    expect(await pruneDeliveries(NOW, 30)).toBe(4);
    expect(h.db.webhookDelivery.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date(NOW.getTime() - 30 * 86_400_000) } },
    });
  });
});
