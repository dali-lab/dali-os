import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  currentTerm: vi.fn(),
  currentTermMemberWhere: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { currentTerm, currentTermMemberWhere } from "~/lib/roles";
import { complianceForTerm, myCreditStanding, remindNonCompliant } from "~/education/lib/ce-credits.server";

const db = prisma as any;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(currentTerm).mockResolvedValue({ id: "t1", code: "27W" } as never);
  vi.mocked(currentTermMemberWhere).mockResolvedValue({ membershipStatus: "Active" } as never);
  db.cECredit.count.mockResolvedValue(0);
  db.cECredit.groupBy.mockResolvedValue([]);
  db.user.findMany.mockResolvedValue([]);
  db.term.findUnique.mockResolvedValue({ code: "27W" });
});

describe("myCreditStanding", () => {
  it("returns null for an alum so no CE banner shows", async () => {
    db.user.findUnique.mockResolvedValue({ membershipStatus: "Alumni", adminMembership: null });
    expect(await myCreditStanding("u1")).toBeNull();
    expect(db.cECredit.count).not.toHaveBeenCalled();
  });

  it("still returns null for staff", async () => {
    db.user.findUnique.mockResolvedValue({ membershipStatus: "Active", adminMembership: { isStaff: true } });
    expect(await myCreditStanding("u1")).toBeNull();
  });

  it("returns the standing for an active member", async () => {
    db.user.findUnique.mockResolvedValue({ membershipStatus: "Active", adminMembership: null });
    expect(await myCreditStanding("u1")).toEqual({ termCode: "27W", credits: 0, compliant: false });
  });
});

describe("compliance roster", () => {
  it("lists only active members, never alumni", async () => {
    await complianceForTerm("t1");
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ membershipStatus: "Active", NOT: { adminMembership: { isStaff: true } } }),
      }),
    );
  });

  it("reminds only the non-compliant people the roster returns", async () => {
    db.user.findMany.mockResolvedValue([{ id: "a", firstName: "Ada", lastName: "L" }]);
    const res = await remindNonCompliant({ termId: "t1", actorId: "core1" });
    expect(res.reminded).toBe(1);
    expect(vi.mocked(notify).mock.calls[0][0].recipients).toEqual([{ userId: "a", link: "/education" }]);
  });
});
