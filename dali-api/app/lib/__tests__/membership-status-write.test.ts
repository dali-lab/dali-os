import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/dartmouth-refresh.server", () => ({ refreshDartmouthSignals: vi.fn() }));
vi.mock("~/lib/layout-cache.server", () => ({ invalidateLayoutCache: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { recomputeMembershipStatus, syncAndRecomputeMembershipStatus, writeMembershipStatus } from "~/lib/membership-status.server";
import { refreshDartmouthSignals } from "~/lib/dartmouth-refresh.server";
import { invalidateLayoutCache } from "~/lib/layout-cache.server";
import { withDeferredDbHooks } from "~/lib/db-transaction-hooks.server";

const db = prisma as any;
const at = new Date("2026-10-01");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.user.update.mockResolvedValue({});
});

describe("writeMembershipStatus", () => {
  it("stamps the status and emits member.membership_status.changed attributed to the system", async () => {
    await writeMembershipStatus({ userId: "u1", from: "Active", to: "Alumni", at });
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { membershipStatus: "Alumni", membershipStatusComputedAt: at },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "member.membership_status.changed",
      entityId: "u1",
      actor: { kind: "system" },
      data: { from: "Active", to: "Alumni" },
    });
  });

  it("clears the member's unread Core-only notifications when they become an alum", async () => {
    db.notification.updateMany.mockResolvedValue({ count: 2 });
    await writeMembershipStatus({ userId: "u1", from: "Active", to: "Alumni", at });
    const arg = db.notification.updateMany.mock.calls[0][0];
    expect(arg.where).toMatchObject({ recipientUserId: "u1", readAt: null });
    expect(arg.where.eventType.in).toContain("partner.stale");
    expect(arg.where.eventType.in).not.toContain("task.due_reminder");
    expect(arg.data).toEqual({ readAt: at });
  });

  it("leaves notifications alone for any other transition", async () => {
    await writeMembershipStatus({ userId: "u1", from: "Alumni", to: "Active", at });
    await writeMembershipStatus({ userId: "u1", from: "Active", to: "Active", at });
    expect(db.notification.updateMany).not.toHaveBeenCalled();
  });

  it("clears the member's cached roles and gates when the status changes", async () => {
    await writeMembershipStatus({ userId: "u1", from: "Active", to: "Alumni", at });
    expect(invalidateLayoutCache).toHaveBeenCalledWith("roles", ["u1"]);
    expect(invalidateLayoutCache).toHaveBeenCalledWith("gates", ["u1"]);
  });

  it("keeps the cache when the status is unchanged", async () => {
    await writeMembershipStatus({ userId: "u1", from: "Active", to: "Active", at });
    expect(invalidateLayoutCache).not.toHaveBeenCalled();
  });

  it("clears only once the enclosing transaction commits, and never on rollback", async () => {
    let clearedInside = true;
    await withDeferredDbHooks(async () => {
      await writeMembershipStatus({ userId: "u1", from: "Active", to: "Alumni", at });
      clearedInside = vi.mocked(invalidateLayoutCache).mock.calls.length > 0;
    });
    expect(clearedInside).toBe(false);
    expect(invalidateLayoutCache).toHaveBeenCalledWith("roles", ["u1"]);

    vi.mocked(invalidateLayoutCache).mockClear();
    await expect(
      withDeferredDbHooks(async () => {
        await writeMembershipStatus({ userId: "u1", from: "Active", to: "Alumni", at });
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    expect(invalidateLayoutCache).not.toHaveBeenCalled();
  });

  it("stamps but emits nothing when the status is unchanged", async () => {
    await writeMembershipStatus({ userId: "u1", from: "Active", to: "Active", at });
    expect(db.user.update).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.user.update.mockRejectedValue(new Error("boom"));
    await expect(writeMembershipStatus({ userId: "u1", from: "Active", to: "Alumni", at })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { user: { update: vi.fn().mockResolvedValue({}) }, notification: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) } };
    await writeMembershipStatus({ userId: "u1", from: "Active", to: "Alumni", at }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});

describe("recomputeMembershipStatus", () => {
  const member = (over: Record<string, unknown> = {}) => ({
    membershipStatus: "Active",
    membershipStatusComputedAt: new Date("2026-09-01"),
    membershipStatusOverride: "Alumni",
    graduatedAt: null,
    classYear: null,
    dartmouthIsAlum: null,
    dartmouthIsStudent: null,
    dartmouthAffiliation: null,
    dartmouthDepartmentClass: null,
    daliMember: { id: "m1" },
    ...over,
  });

  it("writes through the owner when the resolved status differs", async () => {
    db.user.findUnique.mockResolvedValue(member());
    expect(await recomputeMembershipStatus("u1")).toBe("Alumni");
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ data: { from: "Active", to: "Alumni" } }));
  });

  it("writes nothing for a non-member or an unchanged, already-stamped status", async () => {
    db.user.findUnique.mockResolvedValue(member({ daliMember: null }));
    expect(await recomputeMembershipStatus("u1")).toBeNull();
    db.user.findUnique.mockResolvedValue(member({ membershipStatus: "Alumni" }));
    expect(await recomputeMembershipStatus("u1")).toBe("Alumni");
    expect(db.user.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("syncAndRecomputeMembershipStatus", () => {
  beforeEach(() => db.user.findUnique.mockResolvedValue(null));

  it("returns whether the signals were refreshed and recomputes", async () => {
    vi.mocked(refreshDartmouthSignals).mockResolvedValue(true);
    expect(await syncAndRecomputeMembershipStatus("u1", { force: true })).toBe(true);
    expect(db.user.findUnique).toHaveBeenCalled();
    vi.mocked(refreshDartmouthSignals).mockResolvedValue(false);
    expect(await syncAndRecomputeMembershipStatus("u1")).toBe(false);
  });

  it("swallows a failure by default so fire-and-forget callers never reject", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(refreshDartmouthSignals).mockRejectedValue(new Error("People API down"));
    expect(await syncAndRecomputeMembershipStatus("u1")).toBe(false);
  });

  it("rethrows when asked not to swallow", async () => {
    vi.mocked(refreshDartmouthSignals).mockRejectedValue(new Error("People API down"));
    await expect(syncAndRecomputeMembershipStatus("u1", { swallow: false })).rejects.toThrow("People API down");
  });
});
