import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit, type EventTx } from "~/lib/events/emit.server";
import { recordCycleStatus } from "~/hiring/lib/cycle-status.server";

const db = { applicationCycleStatusUpdate: { create: vi.fn() } };
const tx = db as unknown as EventTx;

beforeEach(() => {
  vi.clearAllMocks();
  db.applicationCycleStatusUpdate.create.mockResolvedValue({});
});

describe("recordCycleStatus", () => {
  it("writes the status row and emits with the member as actor", async () => {
    const request = new Request("https://example.test/x");
    await recordCycleStatus(tx, { cycleId: "c1", newStatus: "Open", userId: "u1", force: true, request });
    expect(db.applicationCycleStatusUpdate.create).toHaveBeenCalledWith({
      data: { applicationCycleId: "c1", newStatus: "Open", userId: "u1" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "hiring.cycle.status_changed",
      entityId: "c1",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", newStatus: "Open" },
      auditMetadata: { force: true },
      request,
    });
  });

  it("emits as the system when no user caused the change", async () => {
    await recordCycleStatus(tx, { cycleId: "c1", newStatus: "UnderReview", userId: null });
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ actor: { kind: "system" } }));
  });

  it("emits nothing when the write throws", async () => {
    db.applicationCycleStatusUpdate.create.mockRejectedValue(new Error("boom"));
    await expect(recordCycleStatus(tx, { cycleId: "c1", newStatus: "Open", userId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
