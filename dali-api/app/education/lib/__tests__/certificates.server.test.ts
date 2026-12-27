import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/gmail", () => ({ sendEmail: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/gmail-integration.server", () => ({
  getSender: vi.fn().mockResolvedValue(null),
  noteSenderHealth: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { notify } from "~/lib/notify.server";
import {
  certificateEligibility,
  closeOutOffering,
  previewCloseOut,
  reopenOffering,
} from "~/education/lib/certificates.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
> & {
  $transaction: ReturnType<typeof vi.fn>;
  $queryRaw: ReturnType<typeof vi.fn>;
};

describe("certificateEligibility", () => {
  it("passes a miniseries exactly at the 80% boundary", () => {
    expect(
      certificateEligibility({ type: "Miniseries", totalSessions: 5, present: 4, excused: 0 }),
    ).toBe(true);
    expect(
      certificateEligibility({ type: "Miniseries", totalSessions: 5, present: 3, excused: 0 }),
    ).toBe(false);
  });

  it("counts excused toward completion", () => {
    expect(
      certificateEligibility({ type: "Miniseries", totalSessions: 5, present: 3, excused: 1 }),
    ).toBe(true);
  });

  it("holds a fellowship to the attendance threshold, like a miniseries", () => {
    expect(
      certificateEligibility({ type: "Fellowship", totalSessions: 10, present: 8, excused: 0 }),
    ).toBe(true);
    expect(
      certificateEligibility({ type: "Fellowship", totalSessions: 10, present: 1, excused: 0 }),
    ).toBe(false);
  });

  it("workshops need a single Present mark", () => {
    expect(
      certificateEligibility({ type: "Workshop", totalSessions: 1, present: 1, excused: 0 }),
    ).toBe(true);
    expect(
      certificateEligibility({ type: "Workshop", totalSessions: 1, present: 0, excused: 1 }),
    ).toBe(false);
  });

  it("no sessions → not eligible", () => {
    expect(
      certificateEligibility({ type: "Workshop", totalSessions: 0, present: 0, excused: 0 }),
    ).toBe(false);
  });

  describe("minSessions", () => {
    const base = { type: "Miniseries" as const, totalSessions: 6, threshold: 0.8 };

    it("passes at exactly the required count and fails one below", () => {
      expect(certificateEligibility({ ...base, present: 3, excused: 0, minSessions: 3 })).toBe(true);
      expect(certificateEligibility({ ...base, present: 2, excused: 0, minSessions: 3 })).toBe(false);
    });

    it("counts excused absences toward the count", () => {
      expect(certificateEligibility({ ...base, present: 2, excused: 1, minSessions: 3 })).toBe(true);
    });

    it("overrides the percentage threshold in both directions", () => {
      // 3/6 = 50% fails 80% but meets a 3-session rule.
      expect(certificateEligibility({ ...base, present: 3, excused: 0, minSessions: 3 })).toBe(true);
      // 6/6 = 100% passes 80% but misses a 7-session rule.
      expect(certificateEligibility({ ...base, present: 6, excused: 0, minSessions: 7 })).toBe(false);
    });

    it("falls back to the percentage when null", () => {
      expect(certificateEligibility({ ...base, present: 3, excused: 0, minSessions: null })).toBe(false);
      expect(certificateEligibility({ ...base, present: 5, excused: 0, minSessions: null })).toBe(true);
    });

    it("does not apply to workshops", () => {
      expect(
        certificateEligibility({ type: "Workshop", totalSessions: 1, present: 1, excused: 0, minSessions: 5 }),
      ).toBe(true);
    });

    it("still requires at least one session to exist", () => {
      expect(certificateEligibility({ ...base, totalSessions: 0, present: 0, excused: 0, minSessions: 0 })).toBe(false);
    });
  });

  it("uses a non-default threshold when provided", () => {
    // 3/6 = 50%, which is below 80% but passes a 50% threshold.
    expect(
      certificateEligibility({
        type: "Miniseries",
        totalSessions: 6,
        present: 3,
        excused: 0,
        threshold: 0.5,
      }),
    ).toBe(true);
    // 2/6 ≈ 33%, still below 50%.
    expect(
      certificateEligibility({
        type: "Miniseries",
        totalSessions: 6,
        present: 2,
        excused: 0,
        threshold: 0.5,
      }),
    ).toBe(false);
  });

  it("defaults to 80% when threshold is omitted", () => {
    // Matches the existing boundary test — explicit check that omitting threshold
    // is identical to passing 0.8.
    expect(
      certificateEligibility({ type: "Miniseries", totalSessions: 5, present: 4, excused: 0 }),
    ).toBe(
      certificateEligibility({
        type: "Miniseries",
        totalSessions: 5,
        present: 4,
        excused: 0,
        threshold: 0.8,
      }),
    );
  });
});

describe("closeOutOffering", () => {
  const applicant = {
    id: "user-1",
    firstName: "Ada",
    daliEmail: null,
    dartmouthEmail: null,
    personalEmail: null,
    netId: "f00xyz",
  };

  function offeringRow(overrides: Record<string, unknown> = {}) {
    return {
      id: "off-1",
      title: "Test Series",
      type: "Miniseries",
      closedOutAt: null,
      startsAt: null,
      registrationOpensAt: new Date("2026-09-01T00:00:00Z"),
      completionThreshold: 0.8,
      _count: { sessions: 1 },
      applications: [
        {
          id: "app-1",
          attendances: [{ status: "Present" }],
          certificate: null,
          applicant,
        },
        {
          id: "app-2",
          attendances: [{ status: "Absent" }],
          certificate: null,
          applicant: { ...applicant, id: "user-2" },
        },
      ],
      instructors: [{ userId: "instr-1" }],
      ...overrides,
    };
  }

  beforeEach(() => {
    vi.resetAllMocks();
    // Teaching-credit grants + the closedOutAt stamp run inside a $transaction
    // under the offering row lock; drive the callback with the mock client.
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) =>
      typeof fn === "function"
        ? (fn as (tx: unknown) => Promise<unknown>)(mockPrisma)
        : Promise.all(fn as Promise<unknown>[]),
    );
    mockPrisma.$queryRaw.mockResolvedValue([]);
    mockPrisma.educationCertificate.create.mockResolvedValue({ id: "cert-1" });
    mockPrisma.educationOffering.update.mockResolvedValue({});
    mockPrisma.auditLog = { findFirst: vi.fn().mockResolvedValue(null) };
    mockPrisma.cECredit.create.mockResolvedValue({ id: "credit-1" });
    mockPrisma.notification.create.mockResolvedValue({});
    vi.mocked(notify).mockResolvedValue(undefined as never);
    vi.mocked(emit).mockResolvedValue(undefined);
    vi.mocked(emitMany).mockResolvedValue(undefined);
    mockPrisma.term.findFirst.mockResolvedValue({ id: "term-1" });
  });

  it("issues to eligible students only and reports counts", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue(offeringRow());

    const result = await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });

    expect(result).toEqual({ ok: true, issued: 1, alreadyIssued: 0, ineligible: 1 });
    expect(mockPrisma.educationCertificate.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.educationCertificate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { applicationId: "app-1", issuedById: "core-1", templateId: null },
      }),
    );
  });

  it("emits certificate.issued per certificate, then credits, then closed_out, and notifies after the writes", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue(offeringRow());
    const request = new Request("http://x");
    const actor = { kind: "member", userId: "core-1" };

    await closeOutOffering({ offeringId: "off-1", actorId: "core-1", request });

    expect(emitMany).toHaveBeenCalledExactlyOnceWith(prisma, [
      { type: "education.certificate.issued", entityId: "cert-1", actor, data: { offeringId: "off-1", userId: "user-1" }, request },
    ]);
    expect(vi.mocked(emit).mock.calls.map((c) => c[1].type)).toEqual([
      "education.cecredit.earned",
      "education.offering.closed_out",
    ]);
    expect(vi.mocked(emit).mock.calls[1][1]).toMatchObject({
      entityId: "off-1",
      actor,
      data: { issued: 1, alreadyIssued: 0, ineligible: 1, firstCloseOut: true },
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "education.certificate",
        recipients: [{ userId: "user-1", link: "/education/certificates/cert-1" }],
      }),
    );
  });

  it("emits and notifies nothing when a write inside the close-out throws", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue(offeringRow());
    mockPrisma.educationOffering.update.mockRejectedValueOnce(new Error("db"));
    await expect(closeOutOffering({ offeringId: "off-1", actorId: "core-1" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalledWith(prisma, expect.objectContaining({ type: "education.offering.closed_out" }));
    expect(notify).not.toHaveBeenCalled();
  });

  it("does not stamp or grant credits when another close-out already won the race", async () => {
    mockPrisma.educationOffering.findUnique
      .mockResolvedValueOnce(offeringRow())
      .mockResolvedValueOnce({ closedOutAt: new Date() });
    await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(mockPrisma.educationOffering.update).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening a transaction", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue(offeringRow());
    const txClient = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      educationCertificate: { create: vi.fn().mockResolvedValue({ id: "c" }) },
      educationOffering: { findUnique: vi.fn().mockResolvedValue({ closedOutAt: null }), update: vi.fn() },
      cECredit: { create: vi.fn().mockResolvedValue({ id: "cc" }) },
    };
    await closeOutOffering({ offeringId: "off-1", actorId: "core-1" }, txClient as never);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(txClient.educationCertificate.create).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(txClient, expect.objectContaining({ type: "education.offering.closed_out" }));
  });

  it("is idempotent — re-running skips existing certificates", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue(
      offeringRow({
        closedOutAt: new Date(),
        applications: [
          {
            id: "app-1",
            attendances: [{ status: "Present" }],
            certificate: { id: "cert-1" },
            applicant,
          },
        ],
      }),
    );

    const result = await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });

    expect(result).toEqual({ ok: true, issued: 0, alreadyIssued: 1, ineligible: 0 });
    expect(mockPrisma.educationCertificate.create).not.toHaveBeenCalled();
    // Instructor CE credits only granted on the FIRST close-out.
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
  });

  it("grants instructor CE credits on first close-out only", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue(offeringRow());

    await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });

    expect(mockPrisma.cECredit.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "instr-1",
          reason: "Taught Test Series",
        }),
      }),
    );
  });

  it("credits instructors in the term the offering ran in, even when closed out after it ends", async () => {
    const ranAt = new Date("2026-11-04T23:30:00Z");
    mockPrisma.educationOffering.findUnique.mockResolvedValue(
      offeringRow({ startsAt: ranAt, registrationOpensAt: new Date("2026-10-20T00:00:00Z") }),
    );
    mockPrisma.term.findFirst.mockImplementation(async (args: { where: { startDate?: { lte?: Date } } }) =>
      args.where.startDate?.lte?.getTime() === ranAt.getTime() ? { id: "term-26F" } : { id: "term-27W" },
    );

    await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });

    expect(mockPrisma.cECredit.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "instr-1", termId: "term-26F" }),
      }),
    );
  });

  it("refuses to close out before the offering has finished", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-01T12:00:00Z"), toFake: ["Date"] });
    mockPrisma.educationOffering.findUnique.mockResolvedValue(
      offeringRow({ endsAt: new Date("2026-12-11T03:00:00Z") }),
    );

    const result = await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });
    vi.useRealTimers();

    expect(result).toEqual({
      status: 409,
      error: "This course runs until Dec 10, 2026 and hasn't finished yet. Closing it out issues certificates and marks it complete, so confirm you want to close it out early.",
    });
    expect(mockPrisma.educationCertificate.create).not.toHaveBeenCalled();
  });

  it("closes out a workshop without certificates, still crediting instructors and archiving it", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue(offeringRow({ type: "Workshop" }));

    const result = await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });

    expect(result).toEqual({ ok: true, issued: 0, alreadyIssued: 0, ineligible: 0 });
    expect(mockPrisma.educationCertificate.create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(mockPrisma.cECredit.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.educationOffering.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "Archived" }) }),
    );
  });

  it("doesn't mention certificates when refusing to close out a workshop early", async () => {
    const endsAt = new Date(Date.now() + 86_400_000);
    mockPrisma.educationOffering.findUnique.mockResolvedValue(offeringRow({ type: "Workshop", endsAt }));
    const result = await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });
    expect(result).toMatchObject({ status: 409, error: expect.not.stringContaining("certificate") });
  });

  it("previews who gets a certificate, and nobody for a workshop", async () => {
    const applications = [
      { attendances: [{ status: "Present" }], certificate: null, applicant: { firstName: "Ada", lastName: "L" } },
      { attendances: [], certificate: null, applicant: { firstName: "Bo", lastName: "M" } },
      { attendances: [], certificate: { id: "c1" }, applicant: { firstName: "Cy", lastName: "N" } },
    ];
    mockPrisma.educationOffering.findUnique.mockResolvedValueOnce(offeringRow({ applications }));
    expect(await previewCloseOut("off-1")).toEqual({ eligible: ["Ada L"], belowThreshold: ["Bo M"], issuedTo: ["Cy N"], alreadyIssued: 1 });
    mockPrisma.educationOffering.findUnique.mockResolvedValueOnce(offeringRow({ type: "Workshop", applications }));
    expect(await previewCloseOut("off-1")).toEqual({ eligible: [], belowThreshold: [], issuedTo: ["Cy N"], alreadyIssued: 1 });
  });

  it("closes out early when allowEarly is set", async () => {
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    mockPrisma.educationOffering.findUnique.mockResolvedValue(
      offeringRow({ endsAt: future }),
    );

    const result = await closeOutOffering({
      offeringId: "off-1",
      actorId: "core-1",
      allowEarly: true,
    });

    expect(result).toEqual({ ok: true, issued: 1, alreadyIssued: 0, ineligible: 1 });
  });

  it("closes out a finished offering without allowEarly", async () => {
    const past = new Date(Date.now() - 24 * 60 * 60 * 1000);
    mockPrisma.educationOffering.findUnique.mockResolvedValue(
      offeringRow({ endsAt: past }),
    );

    const result = await closeOutOffering({ offeringId: "off-1", actorId: "core-1" });

    expect(result).toEqual({ ok: true, issued: 1, alreadyIssued: 0, ineligible: 1 });
  });
});

describe("reopenOffering", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) =>
      (fn as (tx: unknown) => Promise<unknown>)(mockPrisma),
    );
  });

  it("emits offering.reopened, and nothing when the update throws", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue({ id: "off-1", status: "Archived", closedOutAt: new Date() });
    const request = new Request("http://x");
    await reopenOffering({ offeringId: "off-1", actorId: "core-1", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.offering.reopened",
      entityId: "off-1",
      actor: { kind: "member", userId: "core-1" },
      data: {},
      request,
    });
    vi.mocked(emit).mockClear();
    mockPrisma.educationOffering.update.mockRejectedValueOnce(new Error("db"));
    await expect(reopenOffering({ offeringId: "off-1", actorId: "core-1" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("clears closedOutAt/closedOutById", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue({
      id: "off-1",
      status: "Draft",
      closedOutAt: new Date(),
    });
    mockPrisma.educationOffering.update.mockResolvedValue({});

    const result = await reopenOffering({ offeringId: "off-1", actorId: "core-1" });

    expect(result).toEqual({ ok: true });
    expect(mockPrisma.educationOffering.update).toHaveBeenCalledWith({
      where: { id: "off-1" },
      data: { closedOutAt: null, closedOutById: null },
    });
  });

  it("is a no-op when the offering was never closed out", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue({
      id: "off-1",
      closedOutAt: null,
    });

    const result = await reopenOffering({ offeringId: "off-1", actorId: "core-1" });

    expect(result).toEqual({ ok: true });
    expect(mockPrisma.educationOffering.update).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing offering", async () => {
    mockPrisma.educationOffering.findUnique.mockResolvedValue(null);

    const result = await reopenOffering({ offeringId: "gone", actorId: "core-1" });

    expect(result).toMatchObject({ status: 404 });
    expect(mockPrisma.educationOffering.update).not.toHaveBeenCalled();
  });
});
