import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  partnerApplication: { updateMany: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit } from "~/lib/events/emit.server";
import { updatePartnerApplication } from "~/partners/lib/partner-application-update.server";

const request = new Request("https://x.test");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.partnerApplication.updateMany.mockResolvedValue({ count: 1 });
});

describe("updatePartnerApplication", () => {
  it("updates in a transaction and emits the sorted field names", async () => {
    expect(await updatePartnerApplication("a1", { title: "T", summary: null }, { actorUserId: "u1", request })).toBe(true);
    expect(db.partnerApplication.updateMany).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { title: "T", summary: null },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.application.updated",
      entityId: "a1",
      actor: { kind: "member", userId: "u1" },
      data: { fields: ["summary", "title"] },
      request,
    });
  });

  it("returns false and emits nothing when the application is gone", async () => {
    db.partnerApplication.updateMany.mockResolvedValue({ count: 0 });
    expect(await updatePartnerApplication("gone", { title: "T" }, { actorUserId: "u1" })).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing for an empty change", async () => {
    expect(await updatePartnerApplication("a1", {}, { actorUserId: "u1" })).toBe(true);
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.partnerApplication.updateMany.mockRejectedValue(new Error("boom"));
    await expect(updatePartnerApplication("a1", { title: "T" }, { actorUserId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { partnerApplication: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) } };
    await updatePartnerApplication("a1", { title: "T" }, { actorUserId: "u1" }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.partnerApplication.updateMany).toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls[0][0]).toBe(tx);
  });
});
