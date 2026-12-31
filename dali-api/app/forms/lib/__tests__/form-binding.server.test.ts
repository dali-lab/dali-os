import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/forms/lib/form-usages.server", () => ({
  formUsages: vi.fn(),
  formPlaces: vi.fn(),
  isActiveExclusiveUsage: (u: { kind: string; ended?: boolean }) =>
    u.kind !== "notification" && u.kind !== "banner" && !u.ended,
  usageNames: (us: { label: string }[]) => us.map((u) => u.label).join(", "),
}));
vi.mock("~/projects/lib/form-slots", () => ({ clearSlotBinding: vi.fn() }));
vi.mock("~/members/lib/onboarding-form.server", () => ({ clearOnboardingFormBinding: vi.fn() }));
vi.mock("~/mentorship/lib/term-forms.server", () => ({ setTermForm: vi.fn() }));
vi.mock("~/education/lib/feedback.server", () => ({ setFormBinding: vi.fn() }));
vi.mock("~/hiring/lib/application-form.server", () => ({ removeDomainChallenge: vi.fn() }));
vi.mock("~/hiring/lib/domain-windows.server", () => ({ canEditDomainSetup: vi.fn() }));
vi.mock("~/hiring/lib/cycle-update.server", () => ({ updateCycle: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { formPlaces, formUsages } from "~/forms/lib/form-usages.server";
import { clearSlotBinding } from "~/projects/lib/form-slots";
import { clearOnboardingFormBinding } from "~/members/lib/onboarding-form.server";
import { setTermForm } from "~/mentorship/lib/term-forms.server";
import { setFormBinding } from "~/education/lib/feedback.server";
import { removeDomainChallenge } from "~/hiring/lib/application-form.server";
import { canEditDomainSetup } from "~/hiring/lib/domain-windows.server";
import { updateCycle } from "~/hiring/lib/cycle-update.server";
import {
  assertBindableForm,
  claimForm,
  listBindableForms,
  listPublishedForms,
  releaseRefusal,
  releaseUsage,
  withFormLock,
} from "~/forms/lib/form-binding.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const usage = (over: Record<string, unknown>) => ({
  kind: "hiring",
  key: "k",
  label: "Somewhere",
  controlsOpen: true,
  oneResponse: false,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.form.findFirst.mockResolvedValue({ id: "f1" });
});

describe("listBindableForms", () => {
  it("lists live forms newest first, with where each is used and a question count for unused ones", async () => {
    const createdAt = new Date("2026-04-30T12:00:00Z");
    mockPrisma.form.findMany.mockResolvedValue([
      { id: "f1", name: "A", published: true, createdAt },
      { id: "f2", name: "A", published: false, createdAt },
    ]);
    vi.mocked(formPlaces).mockResolvedValue(
      new Map([
        ["f1", { usedBy: ["Fall 2026 Hiring"], lastUsedBy: [] }],
        ["f2", { usedBy: [], lastUsedBy: [] }],
      ]),
    );
    mockPrisma.formVersion.findMany.mockResolvedValue([
      { formId: "f2", questions: [{ type: "info" }, { type: "text" }, { type: "pageBreak" }, { type: "textarea" }] },
    ]);
    expect(await listBindableForms()).toEqual([
      { id: "f1", name: "A", published: true, createdAt, usedBy: ["Fall 2026 Hiring"], lastUsedBy: [], questionCount: null },
      { id: "f2", name: "A", published: false, createdAt, usedBy: [], lastUsedBy: [], questionCount: 2 },
    ]);
    expect(mockPrisma.form.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { archivedAt: null, versions: { some: {} } }, orderBy: { createdAt: "desc" } }),
    );
    expect(mockPrisma.formVersion.findMany.mock.calls[0][0].where).toEqual({ formId: { in: ["f2"] } });
  });
});

describe("listPublishedForms", () => {
  it("leaves out unpublished and trashed forms and puts the newest first", async () => {
    mockPrisma.form.findMany.mockResolvedValue([]);
    await listPublishedForms();
    expect(mockPrisma.form.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { published: true, archivedAt: null }, orderBy: { createdAt: "desc" } }),
    );
  });
});

describe("assertBindableForm", () => {
  it("refuses a missing or trashed form", async () => {
    mockPrisma.form.findFirst.mockResolvedValue(null);
    expect(await assertBindableForm("gone")).toBe("That form no longer exists.");
    expect(mockPrisma.form.findFirst).toHaveBeenCalledWith({
      where: { id: "gone", archivedAt: null },
      select: { id: true },
    });
  });

  it("accepts a live form", async () => {
    expect(await assertBindableForm("f1")).toBeNull();
  });
});

describe("claimForm", () => {
  const base = { formId: "f1", selfKey: "onboarding-profile", actorId: "u1" };

  it("404s on a trashed or missing form before looking at usages", async () => {
    mockPrisma.form.findFirst.mockResolvedValue(null);
    expect(await claimForm(base)).toMatchObject({ ok: false, status: 404 });
    expect(formUsages).not.toHaveBeenCalled();
  });

  it("allows a form with no other use, and ignores its own binding", async () => {
    vi.mocked(formUsages).mockResolvedValue([usage({ key: "onboarding-profile", kind: "onboarding-profile" })] as never);
    expect(await claimForm(base)).toEqual({ ok: true, movedFrom: [] });
  });

  it("ignores announcement and banner attachments", async () => {
    vi.mocked(formUsages).mockResolvedValue([usage({ kind: "notification" }), usage({ kind: "banner" })] as never);
    expect(await claimForm(base)).toEqual({ ok: true, movedFrom: [] });
  });

  it("refuses a form another feature uses, naming it, and asks to move", async () => {
    vi.mocked(formUsages).mockResolvedValue([usage({ label: "27W Project Bids", kind: "staffing", key: "staffing:c:s" })] as never);
    const result = await claimForm(base);
    expect(result).toMatchObject({ ok: false, status: 409, needsMove: true });
    expect((result as { error: string }).error).toContain("27W Project Bids");
    expect(clearSlotBinding).not.toHaveBeenCalled();
  });

  it("moves the form off the other feature when allowed", async () => {
    vi.mocked(formUsages).mockResolvedValue([
      usage({ label: "27W Project Bids", kind: "staffing", key: "staffing:cyc1:project-bids" }),
    ] as never);
    const result = await claimForm({ ...base, allowMove: true });
    expect(result).toEqual({ ok: true, movedFrom: ["27W Project Bids"] });
    expect(clearSlotBinding).toHaveBeenCalledWith("cyc1", "project-bids", "u1");
  });

  it("ignores links on ended features and leaves them in place", async () => {
    vi.mocked(formUsages).mockResolvedValue([
      usage({ label: "26F, application form", kind: "hiring", key: "hiring-application:c1", ended: true }),
      usage({ label: "26W Project Bids", kind: "staffing", key: "staffing:c:s", ended: true }),
    ] as never);
    expect(await claimForm({ ...base, allowMove: true })).toEqual({ ok: true, movedFrom: [] });
    expect(clearSlotBinding).not.toHaveBeenCalled();
    expect(updateCycle).not.toHaveBeenCalled();
  });

  it("still refuses when an active link sits beside an ended one", async () => {
    vi.mocked(formUsages).mockResolvedValue([
      usage({ label: "26F, application form", kind: "hiring", key: "hiring-application:c1", ended: true }),
      usage({ label: "27W Project Bids", kind: "staffing", key: "staffing:c:s", ended: false }),
    ] as never);
    const result = await claimForm(base);
    expect(result).toMatchObject({ ok: false, status: 409, needsMove: true });
    expect((result as { error: string }).error).toContain("27W Project Bids");
    expect((result as { error: string }).error).not.toContain("26F");
  });

  it("skips a kind the caller already handles", async () => {
    vi.mocked(formUsages).mockResolvedValue([usage({ kind: "staffing", key: "staffing:c:s" })] as never);
    expect(await claimForm({ ...base, ignoreKind: "staffing" })).toEqual({ ok: true, movedFrom: [] });
  });

  it("stops with the reason when a binding can't be released", async () => {
    vi.mocked(formUsages).mockResolvedValue([
      usage({ kind: "education", key: "education-application:o1", label: "Intro application form" }),
    ] as never);
    const result = await claimForm({ ...base, allowMove: true });
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect((result as { error: string }).error).toContain("can't be moved");
  });

  it("releases nothing when a hiring challenge can't be removed", async () => {
    vi.mocked(formUsages).mockResolvedValue([
      usage({ label: "27W Project Bids", kind: "staffing", key: "staffing:cyc1:project-bids" }),
      usage({ kind: "hiring", key: "hiring-challenge:c1:d1", label: "Fall cycle, Design challenge" }),
    ] as never);
    mockPrisma.cycleDomainForm.findFirst.mockResolvedValue({ id: "cdf1" });
    vi.mocked(canEditDomainSetup).mockResolvedValue(false);
    expect(await claimForm({ ...base, allowMove: true })).toMatchObject({ ok: false, status: 409 });
    expect(clearSlotBinding).not.toHaveBeenCalled();
    expect(removeDomainChallenge).not.toHaveBeenCalled();
  });

  it("releases nothing when any one of the other bindings can't be released", async () => {
    vi.mocked(formUsages).mockResolvedValue([
      usage({ label: "27W Project Bids", kind: "staffing", key: "staffing:cyc1:project-bids" }),
      usage({ kind: "education", key: "education-application:o1", label: "Intro application form" }),
    ] as never);
    const result = await claimForm({ ...base, allowMove: true });
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(clearSlotBinding).not.toHaveBeenCalled();
  });
});

describe("releaseRefusal", () => {
  const challenge = usage({ key: "hiring-challenge:c1:d1", label: "Fall cycle, Design challenge" });

  it("refuses a hiring challenge whose setup is locked or that applicants picked", async () => {
    mockPrisma.cycleDomainForm.findFirst.mockResolvedValue({ id: "cdf1" });
    vi.mocked(canEditDomainSetup).mockResolvedValue(false);
    expect(await releaseRefusal(challenge as never, "f1")).toContain("can't be removed");
    vi.mocked(canEditDomainSetup).mockResolvedValue(true);
    mockPrisma.domainApplication.count.mockResolvedValue(2);
    expect(await releaseRefusal(challenge as never, "f1")).toContain("can't be removed");
    expect(mockPrisma.domainApplication.count).toHaveBeenCalledWith({
      where: { challengeFormVersion: { formId: "f1" }, application: { applicationCycleId: "c1" } },
    });
  });

  it("allows a removable hiring challenge or one that is no longer linked", async () => {
    mockPrisma.cycleDomainForm.findFirst.mockResolvedValue({ id: "cdf1" });
    vi.mocked(canEditDomainSetup).mockResolvedValue(true);
    mockPrisma.domainApplication.count.mockResolvedValue(0);
    expect(await releaseRefusal(challenge as never, "f1")).toBeNull();
    mockPrisma.cycleDomainForm.findFirst.mockResolvedValue(null);
    expect(await releaseRefusal(challenge as never, "f1")).toBeNull();
  });

  it("refuses a continued interest form once the cycle is past draft", async () => {
    const u = usage({ key: "hiring-continued-interest:c1", label: "Fall cycle, continued interest form" });
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
    expect(await releaseRefusal(u as never, "f1")).toContain("draft");
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue(null);
    expect(await releaseRefusal(u as never, "f1")).toBeNull();
  });
});

describe("releaseUsage", () => {
  it("clears partner bindings", async () => {
    await releaseUsage(usage({ kind: "partner-application", key: "partner-application" }) as never, "f1", "u1");
    expect(mockPrisma.partnerApplicationFormBinding.deleteMany).toHaveBeenCalledWith({});
    await releaseUsage(usage({ kind: "partner-survey", key: "partner-survey" }) as never, "f1", "u1");
    expect(mockPrisma.partnerSurveyFormBinding.deleteMany).toHaveBeenCalledWith({});
  });

  it("clears onboarding, mentorship and education feedback through their own writers", async () => {
    await releaseUsage(usage({ kind: "onboarding-profile", key: "onboarding-profile" }) as never, "f1", "u1");
    expect(clearOnboardingFormBinding).toHaveBeenCalledWith("u1", undefined);
    await releaseUsage(usage({ kind: "mentorship", key: "mentorship:t1:d1:mentor" }) as never, "f1", "u1");
    expect(setTermForm).toHaveBeenCalledWith("t1", "d1", "mentor", null, "u1", undefined);
    vi.mocked(setFormBinding).mockResolvedValue({ ok: true });
    await releaseUsage(usage({ kind: "education", key: "education-feedback:o1:session-feedback" }) as never, "f1", "u1");
    expect(setFormBinding).toHaveBeenCalledWith({
      offeringId: "o1",
      slot: "session-feedback",
      formId: null,
      actorId: "u1",
      request: undefined,
    });
  });

  it("only moves a hiring application form off a draft cycle", async () => {
    const u = usage({ kind: "hiring", key: "hiring-application:c1", label: "Fall cycle, application form" });
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
    expect(await releaseUsage(u as never, "f1", "u1")).toContain("draft");
    expect(updateCycle).not.toHaveBeenCalled();

    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue(null);
    expect(await releaseUsage(u as never, "f1", "u1")).toBeNull();
    expect(updateCycle).toHaveBeenCalledWith(expect.objectContaining({ cycleId: "c1", data: { applicationFormId: null } }));
  });

  it("only moves a continued interest form off a draft cycle", async () => {
    const u = usage({ kind: "hiring", key: "hiring-continued-interest:c1", label: "Fall cycle, continued interest form" });
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
    expect(await releaseUsage(u as never, "f1", "u1")).toContain("draft");
    expect(updateCycle).not.toHaveBeenCalled();
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue(null);
    expect(await releaseUsage(u as never, "f1", "u1")).toBeNull();
    expect(updateCycle).toHaveBeenCalledWith(expect.objectContaining({ data: { continuedInterestFormId: null } }));
  });

  it("clears a hiring challenge only while it can still be removed", async () => {
    const u = usage({ kind: "hiring", key: "hiring-challenge:c1:d1", label: "Fall cycle, Design challenge" });
    mockPrisma.cycleDomainForm.findFirst.mockResolvedValue({ id: "cdf1" });
    vi.mocked(removeDomainChallenge).mockResolvedValue("in-use");
    expect(await releaseUsage(u as never, "f1", "u1")).toContain("can't be removed");
    vi.mocked(removeDomainChallenge).mockResolvedValue(null);
    expect(await releaseUsage(u as never, "f1", "u1")).toBeNull();
  });
});

describe("withFormLock", () => {
  it("takes a transaction-scoped advisory lock on the form, then runs the work inside it", async () => {
    const order: string[] = [];
    const tx = { $executeRaw: vi.fn(async () => void order.push("lock")) };
    (mockPrisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction = vi.fn(
      async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
    );
    const result = await withFormLock("f1", async () => {
      order.push("work");
      return "done";
    });
    expect(result).toBe("done");
    expect(order).toEqual(["lock", "work"]);
    const [strings, ...values] = tx.$executeRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(strings.join("?")).toBe("SELECT pg_advisory_xact_lock(hashtext(?))");
    expect(values).toEqual(["f1"]);
    expect(
      (mockPrisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction,
    ).toHaveBeenCalledWith(expect.any(Function), { timeout: 20000, maxWait: 10000 });
  });
});
