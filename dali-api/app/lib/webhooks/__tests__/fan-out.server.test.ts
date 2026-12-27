import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: { webhookSubscription: { findMany: vi.fn() }, webhookDelivery: { deleteMany: vi.fn() } },
  task: vi.fn(),
  ownerOnly: vi.fn(),
  isLabMember: vi.fn(),
  kick: vi.fn(),
}));
vi.mock("~/lib/events/bus.server", () => ({ kickWebhookDelivery: h.kick }));
vi.mock("~/lib/db.server", () => ({ prisma: h.db }));
vi.mock("~/lib/roles", () => ({ isLabMember: h.isLabMember }));
vi.mock("~/lib/events/visibility.server", () => ({ VISIBILITY: { task: h.task, "owner-only": h.ownerOnly } }));

import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { insertDeliveries, matchDeliveries, webhookFanOut } from "../fan-out.server";
import type { EventRow } from "~/lib/events/types";

const event = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1",
  type: "task.status.changed",
  entityType: "Task",
  entityId: "t1",
  actorId: "u9",
  actorKind: "member",
  data: {},
  occurredAt: new Date(),
  position: null,
  ...over,
});

const memberSub = (id: string, userId: string, eventTypes: string[]) => ({ id, userId, eventTypes, serviceAccount: null });
const serviceSub = (id: string, eventTypes: string[], over: Record<string, unknown> = {}) => ({
  id,
  userId: null,
  eventTypes,
  serviceAccount: { userId: "svc1", policy: "member_read", disabledAt: null, ...over },
});

beforeEach(() => {
  vi.resetAllMocks();
  h.task.mockResolvedValue(true);
  h.ownerOnly.mockResolvedValue(true);
  h.isLabMember.mockResolvedValue(true);
});

describe("matchDeliveries", () => {
  it("matches a subscription by event type", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"]), memberSub("s2", "u2", ["page.created"])]);
    expect(await matchDeliveries([event()])).toEqual([{ subscriptionId: "s1", eventId: "e1" }]);
  });

  it("asks only for enabled subscriptions that could match", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([]);
    await matchDeliveries([event(), event({ id: "e2", type: "webhook.test", entityType: "Webhook", entityId: "s7" })]);
    expect(h.db.webhookSubscription.findMany.mock.calls[0][0].where).toEqual({
      disabledAt: null,
      OR: [{ eventTypes: { hasSome: ["task.status.changed", "webhook.test"] } }, { id: { in: ["s7"] } }],
    });
  });

  it("checks the event's visibility rule for the subscription's owner", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"]), memberSub("s2", "u2", ["task.status.changed"])]);
    h.task.mockImplementation(async (_e: EventRow, viewer: { userId: string }) => viewer.userId === "u2");
    expect(await matchDeliveries([event()])).toEqual([{ subscriptionId: "s2", eventId: "e1" }]);
    expect(h.task).toHaveBeenCalledWith(expect.objectContaining({ id: "e1" }), { userId: "u1" }, expect.any(Request));
  });

  it("evaluates visibility as a plain member, so a Core owner's webhook sees only what a member sees", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"])]);
    const seen: boolean[] = [];
    h.task.mockImplementation(async () => (seen.push(elevatedRolesWithheld()), true));
    await matchDeliveries([event()]);
    expect(seen).toEqual([true]);
    expect(elevatedRolesWithheld()).toBe(false);
  });

  it("shares one request across the run so the access checks can memoise", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"]), memberSub("s2", "u2", ["task.status.changed"])]);
    await matchDeliveries([event(), event({ id: "e2", entityId: "t2" })]);
    const requests = new Set(h.task.mock.calls.map((c) => c[2]));
    expect(requests.size).toBe(1);
    expect(h.isLabMember.mock.calls.every((c) => c[1] === [...requests][0])).toBe(true);
  });

  it("asks once per rule, entity, actor and owner, however many subscriptions", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"]), memberSub("s2", "u1", ["task.status.changed"])]);
    await matchDeliveries([event()]);
    expect(h.task).toHaveBeenCalledTimes(1);
  });

  it("stops delivering to an owner who is no longer a member", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"])]);
    h.isLabMember.mockResolvedValue(false);
    expect(await matchDeliveries([event()])).toEqual([]);
    expect(h.task).not.toHaveBeenCalled();
  });

  it("checks a service account's own user, and skips turned-off or public_site accounts", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([
      serviceSub("s1", ["task.status.changed"]),
      serviceSub("s2", ["task.status.changed"], { disabledAt: new Date() }),
      serviceSub("s3", ["task.status.changed"], { policy: "public_site" }),
    ]);
    expect(await matchDeliveries([event()])).toEqual([{ subscriptionId: "s1", eventId: "e1" }]);
    expect(h.task).toHaveBeenCalledWith(expect.anything(), { userId: "svc1" }, expect.any(Request));
    expect(h.isLabMember).not.toHaveBeenCalled();
  });

  it("sends a test event to its own subscription only, whatever the types say", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"]), memberSub("s2", "u1", ["webhook.test"])]);
    const test = event({ id: "e2", type: "webhook.test", entityType: "Webhook", entityId: "s1", actorId: "u1" });
    expect(await matchDeliveries([test])).toEqual([{ subscriptionId: "s1", eventId: "e2" }]);
  });

  it("still applies the owner-only rule to a test event", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", [])]);
    h.ownerOnly.mockResolvedValue(false);
    expect(await matchDeliveries([event({ id: "e2", type: "webhook.test", entityType: "Webhook", entityId: "s1" })])).toEqual([]);
  });

  it("reports a check that throws and keeps matching the rest", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"])]);
    h.task.mockImplementation(async (e: EventRow) => {
      if (e.id === "e1") throw new Error("visibility down");
      return true;
    });
    const onError = vi.fn();
    const pairs = await matchDeliveries([event(), event({ id: "e2", entityId: "t2" })], undefined, onError);
    expect(pairs).toEqual([{ subscriptionId: "s1", eventId: "e2" }]);
    expect(onError).toHaveBeenCalledWith("e1", "subscription s1", expect.objectContaining({ message: "visibility down" }));
  });

  it("reports an owner check that throws for every event it covers", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"])]);
    h.isLabMember.mockRejectedValue(new Error("roles down"));
    const onError = vi.fn();
    expect(await matchDeliveries([event()], undefined, onError)).toEqual([]);
    expect(onError).toHaveBeenCalledWith("e1", "subscription s1", expect.objectContaining({ message: "roles down" }));
  });

  it("throws a failed check when no one is listening for errors", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["task.status.changed"])]);
    h.task.mockRejectedValue(new Error("visibility down"));
    await expect(matchDeliveries([event()])).rejects.toThrow("visibility down");
  });

  it("skips an event type it has no rule for", async () => {
    h.db.webhookSubscription.findMany.mockResolvedValue([memberSub("s1", "u1", ["made.up"])]);
    expect(await matchDeliveries([event({ type: "made.up" })])).toEqual([]);
  });
});

describe("insertDeliveries", () => {
  const tx = { $executeRaw: vi.fn() };
  beforeEach(() => tx.$executeRaw.mockReset().mockResolvedValue(1));

  it("inserts only pairs whose event was committed in this run", async () => {
    await insertDeliveries(tx as never, [event({ id: "e1" })], [
      { subscriptionId: "s1", eventId: "e1" },
      { subscriptionId: "s1", eventId: "other-run" },
    ]);
    const values = tx.$executeRaw.mock.calls[0]!.slice(1);
    expect(values).toEqual([["s1"], ["e1"]]);
  });

  it("does nothing when there is nothing to insert", async () => {
    await insertDeliveries(tx as never, [event()], []);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});

describe("webhookFanOut", () => {
  const tx = { $executeRaw: vi.fn() };

  it("kicks the delivery job once deliveries are inserted", async () => {
    tx.$executeRaw.mockResolvedValue(1);
    await webhookFanOut.commit(tx as never, [event()], [{ subscriptionId: "s1", eventId: "e1" }]);
    expect(h.kick).toHaveBeenCalledOnce();
  });

  it("doesn't kick when nothing was inserted", async () => {
    tx.$executeRaw.mockResolvedValue(0);
    await webhookFanOut.commit(tx as never, [event()], [{ subscriptionId: "s1", eventId: "e1" }]);
    await webhookFanOut.commit(tx as never, [event()], []);
    expect(h.kick).not.toHaveBeenCalled();
  });

  it("prunes deliveries of the events about to be pruned", async () => {
    const cutoff = new Date("2026-11-01");
    await webhookFanOut.beforePrune!(h.db as never, cutoff);
    expect(h.db.webhookDelivery.deleteMany).toHaveBeenCalledWith({
      where: { event: { dispatchedAt: { not: null }, occurredAt: { lt: cutoff } } },
    });
  });
});
