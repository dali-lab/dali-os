import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/education/lib/notifications.server", () => ({
  notifyApplicationStatus: vi.fn(),
  notifyApplicationReceived: vi.fn(),
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { submitApplication } from "~/education/lib/apply.server";
import { notifyApplicationReceived, notifyApplicationStatus } from "~/education/lib/notifications.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
> & {
  $transaction: ReturnType<typeof vi.fn>;
  $queryRaw: ReturnType<typeof vi.fn>;
};

const HOUR = 60 * 60 * 1000;
const now = Date.now();

function offeringRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "off-1",
    status: "Published",
    requiresReview: false,
    capacity: 2,
    registrationOpensAt: new Date(now - HOUR),
    registrationClosesAt: new Date(now + HOUR),
    ...overrides,
  };
}

const QUESTIONS = [
  { key: "q1", type: "text", required: true, data: { label: "Why?" } },
];

function formRow() {
  return {
    applicationForm: {
      id: "form-1",
      name: "Test — Application",
      versions: [
        { id: "ver-1", questions: QUESTIONS, intro: null, updatedAt: new Date("2026-08-15T00:00:00Z") },
      ],
    },
  };
}

beforeEach(() => {
  // resetAllMocks (not clearAllMocks): tests that return early leave unread
  // mockResolvedValueOnce values queued, which clearAllMocks would keep.
  vi.resetAllMocks();
  // Interactive transaction: run the callback against the same mock client.
  mockPrisma.$transaction.mockImplementation(async (fn: unknown) =>
    typeof fn === "function"
      ? (fn as (tx: unknown) => Promise<unknown>)(mockPrisma)
      : Promise.all(fn as Promise<unknown>[]),
  );
  mockPrisma.$queryRaw.mockResolvedValue([]);
  mockPrisma.formSubmission.create.mockResolvedValue({ id: "sub-1" });
  mockPrisma.educationApplication.create.mockResolvedValue({ id: "app-1" });
  mockPrisma.educationApplication.findUnique.mockResolvedValue(null);
  mockPrisma.educationApplication.count.mockResolvedValue(0);
  mockPrisma.educationApplication.findFirst.mockResolvedValue(null);
});

function primeOfferingAndForm(offering: Record<string, unknown>) {
  // submitApplication reads the offering row first, then
  // loadOfferingApplicationForm re-queries for the bound form.
  mockPrisma.educationOffering.findUnique
    .mockResolvedValueOnce(offering)
    .mockResolvedValueOnce(formRow());
}

describe("submitApplication", () => {
  it("auto-approves an RSVP under capacity", async () => {
    primeOfferingAndForm(offeringRow());
    mockPrisma.educationApplication.count.mockResolvedValue(1); // 1 of 2 seats

    const res = await submitApplication({
      offeringId: "off-1",
      userId: "user-1",
      answers: { q1: "hi" },
    });

    expect(res).toEqual({ ok: true, status: "Approved" });
    expect(mockPrisma.educationApplication.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "Approved", waitlistRank: null }),
      }),
    );
    expect(emit).toHaveBeenCalledWith(prisma, expect.objectContaining({
      type: "form.response_submitted",
      entityId: "form-1",
      actor: { kind: "member", userId: "user-1" },
      data: { submissionId: "sub-1", submitterId: "user-1", enteredById: null },
    }));
  });

  it("waitlists past capacity with the next FIFO rank", async () => {
    primeOfferingAndForm(offeringRow());
    mockPrisma.educationApplication.count.mockResolvedValue(2); // full
    mockPrisma.educationApplication.findFirst.mockResolvedValue({ waitlistRank: 4 });

    const res = await submitApplication({
      offeringId: "off-1",
      userId: "user-1",
      answers: { q1: "hi" },
    });

    expect(res).toEqual({ ok: true, status: "Waitlisted" });
    expect(mockPrisma.educationApplication.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "Waitlisted", waitlistRank: 5 }),
      }),
    );
  });

  it("leaves review-required applications as Submitted", async () => {
    primeOfferingAndForm(offeringRow({ requiresReview: true }));

    const res = await submitApplication({
      offeringId: "off-1",
      userId: "user-1",
      answers: { q1: "hi" },
    });

    expect(res).toEqual({ ok: true, status: "Submitted" });
    // The seat count must not even be consulted for review-required offerings.
    expect(mockPrisma.educationApplication.count).not.toHaveBeenCalled();
    expect(notifyApplicationReceived).toHaveBeenCalledExactlyOnceWith("app-1");
    expect(notifyApplicationStatus).not.toHaveBeenCalled();
  });

  it("sends no receipt for a decided RSVP", async () => {
    primeOfferingAndForm(offeringRow());
    await submitApplication({ offeringId: "off-1", userId: "user-1", answers: { q1: "hi" } });
    expect(notifyApplicationStatus).toHaveBeenCalledWith("app-1");
    expect(notifyApplicationReceived).not.toHaveBeenCalled();
  });

  it("rejects when the registration window is closed", async () => {
    primeOfferingAndForm(
      offeringRow({ registrationClosesAt: new Date(now - HOUR / 2) }),
    );

    const res = await submitApplication({
      offeringId: "off-1",
      userId: "user-1",
      answers: { q1: "hi" },
    });

    expect(res).toMatchObject({ status: 400 });
    expect(mockPrisma.educationApplication.create).not.toHaveBeenCalled();
  });

  it("rejects unpublished offerings", async () => {
    primeOfferingAndForm(offeringRow({ status: "Draft" }));

    const res = await submitApplication({
      offeringId: "off-1",
      userId: "user-1",
      answers: { q1: "hi" },
    });

    expect(res).toMatchObject({ status: 400 });
  });

  it("rejects a second application once decided", async () => {
    primeOfferingAndForm(offeringRow());
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-1",
      status: "Approved",
      formSubmissionId: "sub-1",
    });

    const res = await submitApplication({
      offeringId: "off-1",
      userId: "user-1",
      answers: { q1: "hi" },
    });

    expect(res).toMatchObject({ status: 409 });
  });

  it("enforces required questions", async () => {
    primeOfferingAndForm(offeringRow());

    const res = await submitApplication({
      offeringId: "off-1",
      userId: "user-1",
      answers: {},
    });

    expect(res).toMatchObject({ status: 400 });
    expect(String((res as { error: string }).error)).toContain("required");
  });

  it("re-applies a withdrawn applicant through the decision branch", async () => {
    primeOfferingAndForm(offeringRow());
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-1",
      status: "Withdrawn",
      formSubmissionId: "sub-1",
    });
    mockPrisma.educationApplication.count.mockResolvedValue(0);

    const res = await submitApplication({
      offeringId: "off-1",
      userId: "user-1",
      answers: { q1: "hi" },
    });

    expect(res).toEqual({ ok: true, status: "Approved" });
    expect(mockPrisma.educationApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "app-1" },
        data: expect.objectContaining({ status: "Approved" }),
      }),
    );
  });
});


describe("submitApplication with rules", () => {
  const RULE_QUESTIONS = [
    { key: "diet", type: "select", required: true, data: { label: "Diet", options: ["None", "Other"] } },
    {
      key: "details",
      type: "text",
      required: true,
      data: { label: "Details", showIf: { questionKey: "diet", op: "is", value: "Other" } },
    },
  ];
  const prime = () =>
    mockPrisma.educationOffering.findUnique
      .mockResolvedValueOnce(offeringRow())
      .mockResolvedValueOnce({
        applicationForm: {
          id: "form-1",
          name: "Application",
          versions: [{ id: "ver-1", questions: RULE_QUESTIONS, intro: null, updatedAt: new Date() }],
        },
      });
  const apply = (answers: Record<string, unknown>) =>
    submitApplication({ offeringId: "off-1", userId: "user-1", answers });

  it("does not require a hidden question and stores no hidden answer", async () => {
    prime();
    expect(await apply({ diet: "None", details: "stale" })).toMatchObject({ ok: true });
    expect(mockPrisma.formSubmission.create.mock.calls[0][0].data.answers).toEqual({ diet: "None" });
  });

  it("requires the question when its rule shows it", async () => {
    prime();
    expect(await apply({ diet: "Other" })).toMatchObject({ status: 400 });
    expect(mockPrisma.formSubmission.create).not.toHaveBeenCalled();
  });
});

describe("submitApplication events", () => {
  const actor = { kind: "member", userId: "user-1" };

  it("emits application.submitted for a new application with the decided status", async () => {
    primeOfferingAndForm(offeringRow());
    mockPrisma.educationApplication.count.mockResolvedValue(0);
    const request = new Request("http://x");
    await submitApplication({ offeringId: "off-1", userId: "user-1", answers: { q1: "hi" }, request });
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith(prisma, expect.objectContaining({ type: "form.response_submitted", request }));
    expect(emit).toHaveBeenCalledWith(prisma, {
      type: "education.application.submitted",
      entityId: "app-1",
      actor,
      data: { offeringId: "off-1", status: "Approved" },
      request,
    });
  });

  it("emits for a resubmission against the existing application id", async () => {
    primeOfferingAndForm(offeringRow({ requiresReview: true }));
    mockPrisma.educationApplication.findUnique.mockResolvedValue({
      id: "app-7",
      status: "Submitted",
      formSubmissionId: "sub-1",
    });
    await submitApplication({ offeringId: "off-1", userId: "user-1", answers: { q1: "hi" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({
      type: "education.application.submitted",
      entityId: "app-7",
      data: { offeringId: "off-1", status: "Submitted" },
    }));
    expect(notifyApplicationReceived).not.toHaveBeenCalled();
  });

  it("emits nothing when validation, the window or a prior decision stops the submit", async () => {
    primeOfferingAndForm(offeringRow());
    await submitApplication({ offeringId: "off-1", userId: "user-1", answers: {} });
    primeOfferingAndForm(offeringRow({ status: "Draft" }));
    await submitApplication({ offeringId: "off-1", userId: "user-1", answers: { q1: "hi" } });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the insert throws", async () => {
    primeOfferingAndForm(offeringRow());
    mockPrisma.educationApplication.create.mockRejectedValueOnce(new Error("db"));
    await expect(
      submitApplication({ offeringId: "off-1", userId: "user-1", answers: { q1: "hi" } }),
    ).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: "education.application.submitted" }));
  });

  it("uses a passed tx instead of opening a transaction", async () => {
    primeOfferingAndForm(offeringRow());
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      educationApplication: { count: vi.fn().mockResolvedValue(0), create: vi.fn().mockResolvedValue({ id: "t1" }) },
      formSubmission: { create: vi.fn().mockResolvedValue({ id: "s1" }) },
    };
    await submitApplication({ offeringId: "off-1", userId: "user-1", answers: { q1: "hi" } }, tx as never);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "t1" }));
  });
});
