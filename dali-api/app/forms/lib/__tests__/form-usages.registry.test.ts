import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import {
  formTrashBlocker,
  formUsages,
  isActiveExclusiveUsage,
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
    expect(usages.map((u) => u.href)).toEqual(["/education/o1?as=manage", "/education/o1?as=manage"]);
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

describe("ended usages", () => {
  const past = new Date("2020-01-01");
  const future = new Date("2999-01-01");
  const endedOf = async () => Object.fromEntries((await formUsages("f1")).map((u) => [u.key, u.ended]));

  it("marks mentorship links by whether the term has ended", async () => {
    mockPrisma.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", domainId: "d1", role: "mentor", term: { code: "20W", endDate: past }, domain: { displayName: "Design" } },
      { termId: "t2", domainId: "d1", role: "mentor", term: { code: "99W", endDate: future }, domain: { displayName: "Design" } },
    ]);
    expect(await endedOf()).toEqual({ "mentorship:t1:d1:mentor": true, "mentorship:t2:d1:mentor": false });
  });

  it("marks staffing links by whether the cycle's term has ended", async () => {
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      { slot: "intent-to-work", staffingCycleId: "c1", staffingCycle: { term: { id: "t1", code: "20W", endDate: past } } },
      { slot: "intent-to-work", staffingCycleId: "c2", staffingCycle: { term: { id: "t2", code: "99W", endDate: future } } },
    ]);
    expect(await endedOf()).toEqual({
      "staffing:c1:intent-to-work": true,
      "staffing:c2:intent-to-work": false,
    });
  });

  it("marks hiring application, continued interest and challenge links by the cycle's latest status", async () => {
    const done = { statusUpdates: [{ newStatus: "Completed" }] };
    const open = { statusUpdates: [{ newStatus: "Open" }] };
    mockPrisma.applicationCycle.findMany
      .mockResolvedValueOnce([{ id: "a1", name: "Old", ...done }, { id: "a2", name: "New", ...open }])
      .mockResolvedValueOnce([{ id: "a1", name: "Old", ...done }, { id: "a3", name: "Fresh", statusUpdates: [] }]);
    mockPrisma.cycleDomainForm.findMany.mockResolvedValue([
      { applicationCycle: { id: "a1", name: "Old", ...done }, domain: { id: "d1", displayName: "Design" } },
      { applicationCycle: { id: "a2", name: "New", ...open }, domain: { id: "d1", displayName: "Design" } },
    ]);
    expect(await endedOf()).toEqual({
      "hiring-application:a1": true,
      "hiring-application:a2": false,
      "hiring-continued-interest:a1": true,
      "hiring-continued-interest:a3": false,
      "hiring-challenge:a1:d1": true,
      "hiring-challenge:a2:d1": false,
    });
    expect(mockPrisma.applicationCycle.findMany).toHaveBeenCalledWith({
      where: { applicationFormId: "f1" },
      select: { id: true, applicationFormId: true, name: true, statusUpdates: { orderBy: { createdAt: "desc" }, take: 1, select: { newStatus: true } } },
    });
  });

  it("marks education links ended when the offering is archived or past its end", async () => {
    mockPrisma.educationOffering.findMany.mockResolvedValue([
      { id: "o1", title: "Old", status: "Published", endsAt: past },
      { id: "o2", title: "Shelved", status: "Archived", endsAt: null },
      { id: "o3", title: "Live", status: "Published", endsAt: future },
    ]);
    mockPrisma.educationFormBinding.findMany.mockResolvedValue([
      { slot: "session-feedback", offering: { id: "o1", title: "Old", status: "Published", endsAt: past } },
      { slot: "session-feedback", offering: { id: "o3", title: "Live", status: "Published", endsAt: null } },
    ]);
    expect(await endedOf()).toEqual({
      "education-application:o1": true,
      "education-application:o2": true,
      "education-application:o3": false,
      "education-feedback:o1:session-feedback": true,
      "education-feedback:o3:session-feedback": false,
    });
  });

  it("never ends the partner and onboarding singletons", async () => {
    mockPrisma.partnerApplicationFormBinding.findFirst.mockResolvedValue({ id: "x" });
    mockPrisma.partnerSurveyFormBinding.findFirst.mockResolvedValue({ id: "y" });
    mockPrisma.onboardingProfileFormBinding.findFirst.mockResolvedValue({ id: "z" });
    expect(Object.values(await endedOf())).toEqual([false, false, false]);
  });

  it("drops ended and attachment usages from the active exclusive set", () => {
    const base = { label: "x", key: "k", controlsOpen: false, oneResponse: false };
    expect(isActiveExclusiveUsage({ ...base, kind: "hiring", ended: false })).toBe(true);
    expect(isActiveExclusiveUsage({ ...base, kind: "hiring", ended: true })).toBe(false);
    expect(isActiveExclusiveUsage({ ...base, kind: "banner", ended: false })).toBe(false);
  });

  it("still blocks trash while an ended link exists", async () => {
    mockPrisma.mentorshipTermForm.findMany.mockResolvedValue([
      { termId: "t1", domainId: "d1", role: "mentor", term: { code: "20W", endDate: past }, domain: { displayName: "Design" } },
    ]);
    expect(await formTrashBlocker("f1")).toContain("20W Design mentor form");
  });
});
