import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/dartmouth-refresh.server", () => ({ refreshDartmouthSignals: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { recomputeMembershipStatus, writeMembershipStatus } from "~/lib/membership-status.server";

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
    const tx = { user: { update: vi.fn().mockResolvedValue({}) } };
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
