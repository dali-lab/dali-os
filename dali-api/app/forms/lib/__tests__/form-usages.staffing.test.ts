import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { formUsages, managingUsage, staffingUsage } from "~/forms/lib/form-usages.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

beforeEach(() => {
  vi.resetAllMocks();
  // Every other usage source empty; only the staffing binding matters here.
  for (const delegate of [
    "mentorshipTermForm",
    "partnerApplicationFormBinding",
    "partnerSurveyFormBinding",
    "onboardingProfileFormBinding",
    "applicationCycle",
    "cycleDomainForm",
    "educationOffering",
    "educationFormBinding",
    "banner",
  ]) {
    mockPrisma[delegate].findMany?.mockResolvedValue([]);
    mockPrisma[delegate].findFirst?.mockResolvedValue(null);
  }
  mockPrisma.notification.count.mockResolvedValue(0);
});

describe("staffing usage", () => {
  it("carries the term code {{term}} resolves to, and reads as managed", async () => {
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      {
        slot: "intent-to-work",
        staffingCycleId: "cyc-27w",
        staffingCycle: { term: { id: "term-27w", code: "27W" } },
      },
    ]);

    const usages = await formUsages("form-1");
    const staffing = staffingUsage(usages);

    expect(staffing).toMatchObject({
      kind: "staffing",
      label: "27W Intent to Work",
      termCode: "27W",
    });
    // Managed means the generic distribution settings stay hidden and the
    // server refuses changes to them, one-response included.
    expect(managingUsage(usages)?.kind).toBe("staffing");
  });

  it.each(["intent-to-work", "project-bids", "level-up"])(
    "links %s to its own page, on the bound term, with settings open",
    async (slot) => {
      mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
        { slot, staffingCycle: { term: { id: "term-27w", code: "27W" } } },
      ]);

      const usages = await formUsages("form-1");

      expect(managingUsage(usages)?.href).toBe(
        `/core/${slot}?term=term-27w&settings=1`,
      );
    },
  );

  it.each(["intent-to-work", "project-bids", "level-up"])(
    "links %s to the Term forms page when core-term-forms is on",
    async (slot) => {
      mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
        { slot, staffingCycle: { term: { id: "term-27w", code: "27W" } } },
      ]);

      const usages = await formUsages("form-1", { termForms: true });

      expect(managingUsage(usages)?.href).toBe(
        `/core/term-forms/${slot}?term=term-27w&settings=1`,
      );
    },
  );

  it("carries each slot's saved columns, or null before any are matched", async () => {
    const entry = { role: "target-level", label: "Applying For", source: "question", questionKey: "q-level", order: 0 };
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      { slot: "level-up", staffingCycleId: "cyc-27w", columnMapping: { version: 1, entries: [entry] }, staffingCycle: { term: { id: "term-27w", code: "27W" } } },
      { slot: "level-up", staffingCycleId: "cyc-26f", columnMapping: null, staffingCycle: { term: { id: "term-26f", code: "26F" } } },
    ]);

    const usages = await formUsages("form-1");

    expect(usages.find((u) => u.termCode === "27W")?.columns).toEqual([entry]);
    expect(usages.find((u) => u.termCode === "26F")?.columns).toBeNull();
  });

  it("reports no staffing usage for an unbound form", async () => {
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([]);

    const usages = await formUsages("form-1");

    expect(staffingUsage(usages)).toBeNull();
  });
});

describe("partner usages", () => {
  it.each([
    ["partnerApplicationFormBinding", "partner-application"],
    ["partnerSurveyFormBinding", "partner-survey"],
  ])("%s links to the partner settings modal", async (delegate, kind) => {
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([]);
    mockPrisma[delegate].findFirst.mockResolvedValue({ id: "b1" });

    const usages = await formUsages("form-1");

    expect(managingUsage(usages)).toMatchObject({
      kind,
      href: "/core/partners?settings=1",
    });
  });
});
