import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-survey.server", () => ({ sendPartnerSurvey: vi.fn(), getSurveyFormBinding: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getSurveyFormBinding, sendPartnerSurvey } from "~/partners/lib/partner-survey.server";
import { runPartnerSurveySend } from "~/jobs/partner-survey-send.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const mockSendSurvey = sendPartnerSurvey as unknown as ReturnType<typeof vi.fn>;
const mockBinding = getSurveyFormBinding as unknown as ReturnType<typeof vi.fn>;
const READY = { formId: "f1", formName: "Wrap-up", published: true, publicToken: "tok", hasVersion: true };

const NOW = new Date("2026-10-06T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.projectPartner = { findMany: vi.fn().mockResolvedValue([]) };
  mockSendSurvey.mockResolvedValue({ ok: true });
  mockBinding.mockResolvedValue(READY);
});

describe("runPartnerSurveySend", () => {
  it("queries ended, unsent partnerships within the lookback window", async () => {
    await runPartnerSurveySend({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.projectPartner.findMany).toHaveBeenCalledWith({
      where: {
        endedAt: { not: null, gte: new Date("2026-09-06T12:00:00Z"), lte: NOW },
        surveySentAt: null,
      },
      select: { id: true },
      take: 200,
    });
  });

  it("sends once per candidate, counts successes, and counts a refused send as failed with its reason", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([{ id: "pp1" }, { id: "pp2" }]);
    mockSendSurvey.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: "no contact" });

    const result = await runPartnerSurveySend({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockSendSurvey).toHaveBeenCalledWith({ projectPartnerId: "pp1" });
    expect(mockSendSurvey).toHaveBeenCalledWith({ projectPartnerId: "pp2" });
    expect(result.items).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors).toEqual(["partnership pp2: no contact"]);
  });

  it("counts a send that throws and keeps going", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([{ id: "pp1" }, { id: "pp2" }]);
    mockSendSurvey.mockRejectedValueOnce(new Error("smtp down"));

    const result = await runPartnerSurveySend({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockSendSurvey).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["partnership pp1: smtp down"] });
  });

  it("is a no-op when there are no candidates, without checking the survey form", async () => {
    mockBinding.mockResolvedValue(null);
    const result = await runPartnerSurveySend({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockSendSurvey).not.toHaveBeenCalled();
    expect(mockBinding).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it.each([
    [null, "No survey form is set. Pick one in Partners settings."],
    [{ ...READY, published: false }, 'The survey form "Wrap-up" is not published.'],
    [{ ...READY, publicToken: null }, 'The survey form "Wrap-up" is not published.'],
    [{ ...READY, hasVersion: false }, 'The survey form "Wrap-up" has no questions yet.'],
  ])("throws without sending when the survey form is not ready (%o)", async (binding, message) => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([{ id: "pp1" }]);
    mockBinding.mockResolvedValue(binding);

    await expect(runPartnerSurveySend({ now: NOW, lastSuccessAt: null, settings: {} })).rejects.toThrow(message);
    expect(mockSendSurvey).not.toHaveBeenCalled();
  });
});
