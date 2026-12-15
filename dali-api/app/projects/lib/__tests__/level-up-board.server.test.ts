import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ prisma: { formSubmission: { findMany: vi.fn() } } }));
vi.mock("~/lib/db.server", () => ({ prisma: h.prisma }));
vi.mock("~/lib/roles", () => ({ canManageStaffing: vi.fn() }));
vi.mock("~/admin/lib/eligibility.server", () => ({ applyEligibilityWithNotify: vi.fn() }));
vi.mock("../level-up-targets.server", () => ({ resolveTargetPromotions: vi.fn() }));

import { canManageStaffing } from "~/lib/roles";
import { applyEligibilityWithNotify } from "~/admin/lib/eligibility.server";
import { resolveTargetPromotions } from "../level-up-targets.server";
import { enrichLevelUpRows, levelUpMemberIntent } from "../level-up-board.server";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("enrichLevelUpRows", () => {
  it("adds each row's target and whether Core dismissed it", async () => {
    const target = { domainId: "d1", domainName: "Design", targetLevel: "P2", alreadyPromoted: false };
    vi.mocked(resolveTargetPromotions).mockResolvedValue(new Map([["u1", target]]) as never);
    h.prisma.formSubmission.findMany.mockResolvedValue([{ id: "s2" }]);
    const rows = [
      { submissionId: "s1", userId: "u1" },
      { submissionId: "s2", userId: "u2" },
    ] as never;
    const out = await enrichLevelUpRows(rows, { cycleIds: ["c1"], binding: null });
    expect(out).toMatchObject([
      { userId: "u1", targetPromotion: target, dismissed: false },
      { userId: "u2", targetPromotion: null, dismissed: true },
    ]);
    expect(h.prisma.formSubmission.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1", "s2"] }, reviewedAt: { not: null } },
      select: { id: true },
    });
  });
});

describe("levelUpMemberIntent", () => {
  const form = (fields: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };

  it("ignores other intents", async () => {
    expect(await levelUpMemberIntent("something", { form: form({}), userId: "u1" })).toBeNull();
  });

  it("refuses anyone who can't manage staffing", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(false);
    const res = await levelUpMemberIntent("level-up-member", { form: form({}), userId: "u1" });
    expect(res?.status).toBe(403);
    expect(applyEligibilityWithNotify).not.toHaveBeenCalled();
  });

  it("rejects a bad level", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    const res = await levelUpMemberIntent("level-up-member", {
      form: form({ userId: "u2", domainId: "d1", targetLevel: "P9" }),
      userId: "u1",
    });
    expect(res?.status).toBe(400);
  });

  it("promotes with the actor recorded", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    const res = await levelUpMemberIntent("level-up-member", {
      form: form({ userId: "u2", domainId: "d1", targetLevel: "P2" }),
      userId: "u1",
    });
    expect(await res?.json()).toEqual({ ok: true });
    expect(applyEligibilityWithNotify).toHaveBeenCalledWith({ userId: "u2", domainId: "d1", level: "P2", actorId: "u1" });
  });
});
