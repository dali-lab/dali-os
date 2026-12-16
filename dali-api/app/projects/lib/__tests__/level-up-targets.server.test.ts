import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  prisma: {
    formSubmission: { findMany: vi.fn() },
    domain: { findMany: vi.fn() },
    domainEligibility: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.prisma }));

import { parseLevel, resolveTargetPromotions } from "../level-up-targets.server";

describe("parseLevel", () => {
  it("reads the level out of a labeled option", () => {
    expect(parseLevel("Learner (P1)")).toBe("P1");
    expect(parseLevel("Doer (P2)")).toBe("P2");
    expect(parseLevel("Mentor (P3)")).toBe("P3");
  });

  it("still reads a bare code or name, in any case", () => {
    expect(parseLevel("p2")).toBe("P2");
    expect(parseLevel(" Mentor ")).toBe("P3");
  });

  it("reads nothing from text with no level in it", () => {
    expect(parseLevel("Instructor")).toBeNull();
    expect(parseLevel("P4")).toBeNull();
    expect(parseLevel("")).toBeNull();
  });
});

describe("resolveTargetPromotions", () => {
  const mapping = {
    version: 1,
    entries: [
      { role: "target-domain", source: "question", questionKey: "domain", label: "Applying In" },
      { role: "target-level", source: "question", questionKey: "level", label: "Applying For" },
    ],
  };

  beforeEach(() => {
    vi.resetAllMocks();
    h.prisma.domain.findMany.mockImplementation(async ({ where }: { where: { id?: unknown } }) =>
      where.id ? [] : [{ id: "d-ux", displayName: "UI/UX Design" }],
    );
  });

  it("resolves a labeled level answer to a promotion", async () => {
    h.prisma.formSubmission.findMany.mockResolvedValue([
      { userId: "u1", answers: { domain: "UI/UX Design", level: "Mentor (P3)" } },
    ]);
    h.prisma.domainEligibility.findMany.mockResolvedValue([{ userId: "u1", domainId: "d-ux", level: "P2" }]);

    const out = await resolveTargetPromotions(["u1"], ["c1"], { mapping } as never);

    expect(out.get("u1")).toEqual({
      domainId: "d-ux",
      domainName: "UI/UX Design",
      targetLevel: "P3",
      alreadyPromoted: false,
    });
  });

  it("marks a member already at the level they applied for", async () => {
    h.prisma.formSubmission.findMany.mockResolvedValue([
      { userId: "u1", answers: { domain: "UI/UX Design", level: "Doer (P2)" } },
    ]);
    h.prisma.domainEligibility.findMany.mockResolvedValue([{ userId: "u1", domainId: "d-ux", level: "P3" }]);

    const out = await resolveTargetPromotions(["u1"], ["c1"], { mapping } as never);

    expect(out.get("u1")).toMatchObject({ targetLevel: "P2", alreadyPromoted: true });
  });
});
