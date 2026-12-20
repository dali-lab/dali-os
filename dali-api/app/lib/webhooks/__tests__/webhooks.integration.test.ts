import { createServer, type Server } from "node:http";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { registerFanOut, resetPruneClock, runEventsDispatch } from "~/lib/events/dispatch.server";
import { createApiKey, MAX_KEYS_PER_OWNER } from "~/lib/api-keys.server";
import { matchDeliveries, webhookFanOut } from "../fan-out.server";
import { claimDeliveries, deliverOne, pruneDeliveries } from "../deliver.server";
import { createWebhook, sendTestEvent } from "../subscriptions.server";

const KEY = "b".repeat(64);
process.env.WEBHOOK_SECRET_KEY = KEY;
process.env.WEBHOOKS_ALLOW_LOCAL = "1";

const dispatch = (now = new Date()) =>
  runEventsDispatch({ now, lastSuccessAt: null, settings: { retentionDays: 30 } });

async function member(id: string) {
  await prisma.user.create({ data: { id, firstName: "Ada", lastName: "Lovelace", daliEmail: `${id}@example.edu` } });
  await prisma.dALIMember.create({ data: { userId: id } });
}

async function subscription(userId: string, over: { url?: string; types?: string[] } = {}) {
  const { webhook, secret } = await createWebhook({
    owner: { kind: "user", userId },
    actorUserId: userId,
    name: "Hook",
    url: over.url ?? "http://localhost:9/hook",
    eventTypes: over.types ?? ["webhook.test"],
  });
  return { id: webhook.id, secret };
}

beforeEach(() => registerFanOut(webhookFanOut));
afterEach(() => registerFanOut(null));

describe("owner check constraints", () => {
  it("refuses a key with no owner or two owners", async () => {
    await member("u1");
    const base = { name: "k", prefix: "dali_pat_abcd", scopes: ["mcp:read"], createdById: "u1", expiresAt: new Date(Date.now() + 1e6) };
    await expect(prisma.apiKey.create({ data: { ...base, hash: "h0" } })).rejects.toThrow();
    const account = await prisma.serviceAccount.create({
      data: {
        name: "Bot",
        description: "",
        responsibleUserId: "u1",
        policy: "member_read",
        createdById: "u1",
        user: { create: { isService: true, firstName: "Bot", lastName: "" } },
      },
    });
    await expect(
      prisma.apiKey.create({ data: { ...base, hash: "h1", userId: "u1", serviceAccountId: account.id } }),
    ).rejects.toThrow();
    await expect(prisma.apiKey.create({ data: { ...base, hash: "h2", userId: "u1" } })).resolves.toBeTruthy();
  });

  it("refuses a webhook with no owner or two owners", async () => {
    await member("u1");
    const data = { name: "w", url: "https://example.com", eventTypes: ["webhook.test"], secretEnc: "x", createdById: "u1" };
    await expect(prisma.webhookSubscription.create({ data })).rejects.toThrow();
    await expect(prisma.webhookSubscription.create({ data: { ...data, userId: "u1" } })).resolves.toBeTruthy();
  });
});

describe("key caps", () => {
  it("allows ten active keys and refuses an eleventh, counting only active ones", async () => {
    await member("u1");
    const make = () => createApiKey({ owner: { kind: "user", userId: "u1" }, createdById: "u1", name: "k", expiry: "30d" });
    const made = [];
    for (let i = 0; i < MAX_KEYS_PER_OWNER; i++) made.push(await make());
    await expect(make()).rejects.toMatchObject({ status: 409 });
    await prisma.apiKey.update({ where: { id: made[0]!.key.id }, data: { revokedAt: new Date() } });
    await expect(make()).resolves.toBeTruthy();
  });

  it("holds the cap under concurrent creates", async () => {
    await member("u1");
    const make = () => createApiKey({ owner: { kind: "user", userId: "u1" }, createdById: "u1", name: "k", expiry: "30d" });
    const results = await Promise.allSettled(Array.from({ length: MAX_KEYS_PER_OWNER + 4 }, make));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(MAX_KEYS_PER_OWNER);
    expect(await prisma.apiKey.count()).toBe(MAX_KEYS_PER_OWNER);
  });
});

describe("service users in people lists", () => {
  it("leaves service users out of user and member list queries unless asked", async () => {
    await member("u1");
    await prisma.user.create({ data: { id: "svc", firstName: "Bot", lastName: "", isService: true } });
    await prisma.dALIMember.create({ data: { userId: "svc" } });
    expect((await prisma.user.findMany()).map((u) => u.id)).toEqual(["u1"]);
    expect(await prisma.user.count()).toBe(1);
    expect((await prisma.dALIMember.findMany()).map((m) => m.userId)).toEqual(["u1"]);
    expect((await prisma.user.findMany({ where: { isService: true } })).map((u) => u.id)).toEqual(["svc"]);
    expect((await prisma.user.findUnique({ where: { id: "svc" } }))?.id).toBe("svc");
  });
});

describe("webhook fan-out", () => {
  it("queues a test event for its own subscription only, once", async () => {
    await member("u1");
    const a = await subscription("u1");
    const b = await subscription("u1");
    await sendTestEvent({ id: a.id, actorUserId: "u1" });
    await dispatch();
    const rows = await prisma.webhookDelivery.findMany();
    expect(rows.map((r) => r.subscriptionId)).toEqual([a.id]);
    expect(rows[0]).toMatchObject({ status: "pending", attempts: 0 });
    expect(b.id).not.toBe(a.id);
    await dispatch();
    expect(await prisma.webhookDelivery.count()).toBe(1);
  });

  it("holds one delivery per subscription and event", async () => {
    await member("u1");
    const a = await subscription("u1");
    await sendTestEvent({ id: a.id, actorUserId: "u1" });
    await dispatch();
    const row = await prisma.webhookDelivery.findFirstOrThrow();
    await expect(
      prisma.webhookDelivery.create({ data: { subscriptionId: a.id, eventId: row.eventId, nextAttemptAt: new Date() } }),
    ).rejects.toThrow();
  });

  it("sends an attendance event to the person marked and the people who see times, not to other project members or invitees", async () => {
    const ids = ["organizer", "mentor", "teammate", "invitee", "marked"];
    for (const id of ids) await member(id);
    const term = await prisma.term.create({
      data: {
        code: "99F",
        year: 2099,
        season: "F",
        sortKey: 20994,
        startDate: new Date("2020-01-01T00:00:00Z"),
        endDate: new Date("2099-12-01T00:00:00Z"),
      },
    });
    const domain = await prisma.domain.create({ data: { name: "Engineering", code: "eng", displayName: "Engineering" } });
    const project = await prisma.project.create({ data: { name: "Analytical Engine" } });
    for (const [userId, level] of [["mentor", "P3"], ["teammate", "P2"], ["marked", "P1"]] as const) {
      await prisma.projectAssignment.create({ data: { userId, projectId: project.id, termId: term.id, domainId: domain.id, level } });
    }
    const meeting = await prisma.scheduledMeeting.create({
      data: {
        organizerId: "organizer",
        title: "Standup",
        durationMinutes: 30,
        scopeType: "None",
        ownerCalendarEmail: "organizer@example.edu",
        projectId: project.id,
        participantUserIds: ["invitee", "marked", "teammate", "mentor"],
      },
    });
    const subs = new Map<string, string>();
    for (const id of ids) subs.set((await subscription(id, { types: ["meeting.attendance_marked"] })).id, id);
    const event = {
      id: "evt-1",
      type: "meeting.attendance_marked",
      entityType: "MeetingAttendance",
      entityId: "att-1",
      actorId: "organizer",
      actorKind: "member" as const,
      data: { meetingId: meeting.id, occurrenceStart: new Date().toISOString(), userId: "marked", present: true, status: "Here" },
      occurredAt: new Date(),
      position: null,
    };
    const pairs = await matchDeliveries([event]);
    expect(pairs.map((p) => subs.get(p.subscriptionId)).sort()).toEqual(["marked", "mentor", "organizer"]);
  });

  it("skips a subscription whose owner is no longer a member", async () => {
    await member("u1");
    const a = await subscription("u1");
    await sendTestEvent({ id: a.id, actorUserId: "u1" });
    await prisma.dALIMember.delete({ where: { userId: "u1" } });
    await dispatch();
    expect(await prisma.webhookDelivery.count()).toBe(0);
  });

  it("does not queue a delivery for a subscription deleted while the batch was prepared", async () => {
    await member("u1");
    const a = await subscription("u1");
    await sendTestEvent({ id: a.id, actorUserId: "u1" });
    const events = await prisma.event.findMany();
    const pairs = await (await import("../fan-out.server")).matchDeliveries(events as never);
    await prisma.webhookSubscription.delete({ where: { id: a.id } });
    await prisma.$transaction(async (tx) => {
      await webhookFanOut.commit(tx, events as never, pairs);
    });
    expect(await prisma.webhookDelivery.count()).toBe(0);
  });

  it("deletes deliveries before the events they point at when pruning", async () => {
    await member("u1");
    const a = await subscription("u1");
    await sendTestEvent({ id: a.id, actorUserId: "u1" });
    await dispatch();
    expect(await prisma.webhookDelivery.count()).toBe(1);
    await prisma.event.updateMany({ data: { occurredAt: new Date(Date.now() - 90 * 86_400_000) } });
    resetPruneClock();
    await dispatch();
    expect(await prisma.event.count()).toBe(0);
    expect(await prisma.webhookDelivery.count()).toBe(0);
  });
});

describe("delivery claim", () => {
  async function queue(count: number) {
    await member("u1");
    const a = await subscription("u1");
    await prisma.event.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        id: `e${i}`,
        type: "webhook.test",
        entityType: "Webhook",
        entityId: a.id,
        actorKind: "member" as const,
        actorId: "u1",
        data: {},
        position: BigInt(i + 1),
        dispatchedAt: new Date(),
      })),
    });
    await prisma.webhookDelivery.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        id: `d${i}`,
        subscriptionId: a.id,
        eventId: `e${i}`,
        nextAttemptAt: new Date(Date.now() - 1000 - i),
      })),
    });
    return a;
  }

  it("hands overlapping claims disjoint rows", async () => {
    await queue(20);
    const [x, y] = await Promise.all([claimDeliveries(12, new Date()), claimDeliveries(12, new Date())]);
    const ids = [...x, ...y].map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(20);
  });

  it("skips a row another transaction holds locked", async () => {
    await queue(3);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const lockedP = new Promise<void>((r) => (locked = r));
    const tx = prisma.$transaction(async (t) => {
      await t.$queryRaw`SELECT id FROM "WebhookDelivery" WHERE id = 'd0' FOR UPDATE`;
      locked();
      await held;
    });
    await lockedP;
    const got = await claimDeliveries(10, new Date());
    release();
    await tx;
    expect(got.map((d) => d.id).sort()).toEqual(["d1", "d2"]);
  });

  it("does not hand the same row out again while its lease runs, and skips turned-off subscriptions", async () => {
    const a = await queue(2);
    expect(await claimDeliveries(10, new Date())).toHaveLength(2);
    expect(await claimDeliveries(10, new Date())).toHaveLength(0);
    await prisma.webhookDelivery.updateMany({ data: { nextAttemptAt: new Date(Date.now() - 1000) } });
    await prisma.webhookSubscription.update({ where: { id: a.id }, data: { disabledAt: new Date(), disabledReason: "manual" } });
    expect(await claimDeliveries(10, new Date())).toHaveLength(0);
  });
});

describe("delivery over HTTP", () => {
  let server: Server;
  let seen: { headers: Record<string, string | string[] | undefined>; body: string }[];
  let answer: { status: number; location?: string };

  beforeEach(async () => {
    seen = [];
    answer = { status: 200 };
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        seen.push({ headers: req.headers, body });
        res.writeHead(answer.status, answer.location ? { Location: answer.location } : {});
        res.end("ok");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  });
  afterEach(() => new Promise<void>((r) => server.close(() => r())));

  async function queued() {
    await member("u1");
    const port = (server.address() as AddressInfo).port;
    const a = await subscription("u1", { url: `http://localhost:${port}/hook` });
    await sendTestEvent({ id: a.id, actorUserId: "u1" });
    await dispatch();
    const [claimed] = await claimDeliveries(1, new Date());
    return { a, claimed: claimed! };
  }

  it("posts the serialized event with a signature the receiver can verify", async () => {
    const { a, claimed } = await queued();
    expect(await deliverOne(claimed)).toBe("delivered");
    const [req] = seen;
    expect(req!.headers["dali-event"]).toBe("webhook.test");
    expect(req!.headers["dali-delivery"]).toBe(claimed.id);
    const [t, v1] = String(req!.headers["dali-signature"]).split(",").map((p) => p.split("=")[1]!);
    expect(v1).toBe(createHmac("sha256", a.secret).update(`${t}.${req!.body}`).digest("hex"));
    expect(JSON.parse(req!.body)).toMatchObject({ type: "webhook.test", entity: { type: "Webhook", id: a.id }, version: 1 });
    expect(await prisma.webhookDelivery.findUniqueOrThrow({ where: { id: claimed.id } })).toMatchObject({
      status: "delivered",
      attempts: 1,
      lastStatusCode: 200,
    });
  });

  it("treats a redirect as a failure and schedules the first retry a minute out", async () => {
    answer = { status: 302, location: "http://localhost:1/elsewhere" };
    const { claimed } = await queued();
    const now = new Date();
    expect(await deliverOne(claimed, now)).toBe("failed");
    expect(seen).toHaveLength(1);
    const row = await prisma.webhookDelivery.findUniqueOrThrow({ where: { id: claimed.id } });
    expect(row).toMatchObject({ status: "failed", attempts: 1, lastStatusCode: 302 });
    expect(row.nextAttemptAt.getTime()).toBe(now.getTime() + 60_000);
  });

  it("turns the subscription off after twenty failures in a row and tells its owner", async () => {
    answer = { status: 500 };
    const { a, claimed } = await queued();
    await prisma.webhookSubscription.update({ where: { id: a.id }, data: { consecutiveFailures: 19 } });
    await deliverOne(claimed);
    const sub = await prisma.webhookSubscription.findUniqueOrThrow({ where: { id: a.id } });
    expect(sub).toMatchObject({ consecutiveFailures: 20, disabledReason: "failures" });
    expect(sub.disabledAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { recipientUserId: "u1", eventType: "webhook.disabled" } })).toBe(1);
  });

  it("resets the failure count on success", async () => {
    const { a, claimed } = await queued();
    await prisma.webhookSubscription.update({ where: { id: a.id }, data: { consecutiveFailures: 7 } });
    await deliverOne(claimed);
    expect((await prisma.webhookSubscription.findUniqueOrThrow({ where: { id: a.id } })).consecutiveFailures).toBe(0);
  });

  it("prunes deliveries past retention", async () => {
    const { claimed } = await queued();
    await prisma.webhookDelivery.update({ where: { id: claimed.id }, data: { createdAt: new Date(Date.now() - 40 * 86_400_000) } });
    expect(await pruneDeliveries(new Date(), 30)).toBe(1);
  });
});

