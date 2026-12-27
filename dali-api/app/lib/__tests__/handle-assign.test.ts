import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { assignHandleIfMissing } from "~/lib/handle.server";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.user.findUnique.mockResolvedValue({ handle: null, firstName: "Ada", lastName: "Lovelace" });
  db.user.update.mockResolvedValue({});
});

describe("assignHandleIfMissing", () => {
  it("assigns a handle and emits member.handle.assigned for the system", async () => {
    await assignHandleIfMissing("u1");
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { handle: expect.stringMatching(/^alovelace/) } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "member.handle.assigned",
      entityId: "u1",
      actor: { kind: "system" },
      data: {},
    });
  });

  it("does nothing for a member who already has a handle", async () => {
    db.user.findUnique.mockResolvedValue({ handle: "ada", firstName: "Ada", lastName: "Lovelace" });
    await assignHandleIfMissing("u1");
    expect(db.user.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("swallows a race on the unique handle without emitting", async () => {
    db.user.update.mockRejectedValue(new Error("P2002 unique"));
    await expect(assignHandleIfMissing("u1")).resolves.toBeUndefined();
    expect(emit).not.toHaveBeenCalled();
  });

  it("rethrows any other failure", async () => {
    db.user.update.mockRejectedValue(new Error("boom"));
    await expect(assignHandleIfMissing("u1")).rejects.toThrow("boom");
  });
});
