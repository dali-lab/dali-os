import { describe, expect, it } from "vitest";
import { serializeEvent } from "../serialize";

describe("serializeEvent", () => {
  it("matches the webhook payload shape", () => {
    expect(
      serializeEvent({
        id: "e1",
        type: "task.status.changed",
        entityType: "Task",
        entityId: "t1",
        actorId: "u1",
        actorKind: "member",
        data: { from: "Todo" },
        occurredAt: new Date("2026-12-04T12:00:00Z"),
        position: 12n,
      }),
    ).toEqual({
      id: "e1",
      type: "task.status.changed",
      occurredAt: "2026-12-04T12:00:00.000Z",
      actor: { kind: "member", id: "u1" },
      entity: { type: "Task", id: "t1" },
      data: { from: "Todo" },
      position: "12",
      version: 1,
    });
  });

  it("keeps a missing position and a system actor as null", () => {
    const out = serializeEvent({
      id: "e1", type: "t", entityType: "X", entityId: "x", actorId: null, actorKind: "system",
      data: {}, occurredAt: new Date(0), position: null,
    });
    expect(out.position).toBeNull();
    expect(out.actor).toEqual({ kind: "system", id: null });
  });
});
