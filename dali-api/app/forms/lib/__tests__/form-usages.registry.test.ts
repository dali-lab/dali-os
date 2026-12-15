import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import {
  formTrashBlocker,
  formUsages,
  managingUsage,
  schedulesApply,
  type FormUsage,
} from "~/forms/lib/form-usages.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeEach(() => {
  vi.resetAllMocks();
  for (const delegate of [
    "mentorshipTermForm",
    "staffingCycleFormBinding",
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

describe("usage registry", () => {
  it("lists mentorship term forms without letting them manage the form", async () => {
    mockPrisma.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", domainId: "d1", role: "mentor", term: { code: "27W" }, domain: { displayName: "Design" } },
    ]);
    const usages = await formUsages("f1");
    expect(usages).toEqual([
      expect.objectContaining({
        kind: "mentorship",
        key: "mentorship:t1:d1:mentor",
        label: "27W Design mentor form",
        controlsOpen: false,
        oneResponse: false,
      }),
    ]);
    expect(managingUsage(usages)).toBeNull();
  });

  it("keys education application and feedback slots separately, and only the application controls open", async () => {
    mockPrisma.educationOffering.findMany.mockResolvedValue([{ id: "o1", title: "Intro" }]);
    mockPrisma.educationFormBinding.findMany.mockResolvedValue([
      { slot: "session-feedback", offering: { id: "o1", title: "Intro" } },
    ]);
    const usages = await formUsages("f1");
    expect(usages.map((u) => [u.key, u.controlsOpen, u.oneResponse])).toEqual([
      ["education-application:o1", true, true],
      ["education-feedback:o1:session-feedback", false, true],
    ]);
    expect(usages.map((u) => u.label).join("|")).not.toContain("—");
  });

  it("keys hiring bindings by cycle and domain", async () => {
    mockPrisma.applicationCycle.findMany
      .mockResolvedValueOnce([{ id: "c1", name: "Fall" }])
      .mockResolvedValueOnce([{ id: "c2", name: "Winter" }]);
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { applicationCycle: { id: "c1", name: "Fall" }, domain: { id: "d1", displayName: "Design" } },
    ]);
    const keys = (await formUsages("f1")).map((u) => u.key);
    expect(keys).toEqual(["hiring-application:c1", "hiring-continued-interest:c2", "hiring-challenge:c1:d1"]);
  });
});

describe("schedulesApply", () => {
  const u = (kind: FormUsage["kind"], controlsOpen: boolean) => ({ kind, controlsOpen }) as FormUsage;

  it("applies to unmanaged forms", () => {
    expect(schedulesApply([])).toBe(true);
    expect(schedulesApply([u("mentorship", false)])).toBe(true);
  });

  it("does not apply to forms a feature other than staffing opens and closes", () => {
    expect(schedulesApply([u("partner-application", true)])).toBe(false);
    expect(schedulesApply([u("onboarding-profile", true)])).toBe(false);
  });

  it("applies to staffing forms, whose board sets the window", () => {
    expect(schedulesApply([u("staffing", true)])).toBe(true);
  });
});

describe("formTrashBlocker", () => {
  it("is null for a free form and for announcement or banner attachments", async () => {
    mockPrisma.notification.count.mockResolvedValue(2);
    mockPrisma.banner.findMany.mockResolvedValue([{ id: "b1", name: "Promo" }]);
    expect(await formTrashBlocker("f1")).toBeNull();
  });

  it("names where a bound form is used", async () => {
    mockPrisma.partnerSurveyFormBinding.findFirst.mockResolvedValue({ id: "x" });
    mockPrisma.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", domainId: "d1", role: "mentee", term: { code: "27W" }, domain: { displayName: "Design" } },
    ]);
    const message = await formTrashBlocker("f1");
    expect(message).toContain("Partner post-project survey");
    expect(message).toContain("27W Design mentee form");
    expect(message).toContain("Remove it there before moving it to trash");
  });
});
