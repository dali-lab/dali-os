import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit, memberActor, SYSTEM, type EventTx } from "~/lib/events/emit.server";
import { emitTermFormBindingChanged, emitTermFormClosed, emitTermFormPublished } from "../term-form-events.server";

const tx = {} as EventTx;
const binding = { id: "b1", slot: "intent-to-work", cycleId: "c1" };
const request = new Request("http://x");

beforeEach(() => vi.clearAllMocks());

describe("term form events", () => {
  it("emits published on the binding with the way it opened as audit metadata", async () => {
    await emitTermFormPublished(tx, { binding, actor: memberActor("u1"), via: "reopen", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "core.term_form.published",
      entityId: "b1",
      actor: { kind: "member", userId: "u1" },
      data: { slot: "intent-to-work", cycleId: "c1" },
      auditMetadata: { via: "reopen" },
      request,
    });
  });

  it("emits closed as the system for the scheduled close", async () => {
    await emitTermFormClosed(tx, { binding, actor: SYSTEM });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "core.term_form.closed",
      entityId: "b1",
      actor: { kind: "system" },
      data: { slot: "intent-to-work", cycleId: "c1" },
      request: undefined,
    });
  });

  it("emits the binding change kind", async () => {
    await emitTermFormBindingChanged(tx, { binding, change: "gate", actor: memberActor("u1") });
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      tx,
      expect.objectContaining({
        type: "core.term_form.binding.changed",
        data: { slot: "intent-to-work", cycleId: "c1", change: "gate" },
      }),
    );
  });
});
