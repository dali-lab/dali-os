import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/partners/lib/partner-activity.server", () => ({ logPartnerActivity: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import { runPartnerRequestExpiry } from "~/jobs/partner-request-expiry.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockLogActivity = logPartnerActivity as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-10-06T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as any).$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(prisma));
  mockPrisma.partnerMeetingRequest.findMany.mockResolvedValue([]);
  mockPrisma.partnerMeetingRequest.update.mockResolvedValue({});
  mockLogActivity.mockResolvedValue(undefined);
});

describe("runPartnerRequestExpiry", () => {
  it("marks a past-due Pending request Expired and logs a declined activity", async () => {
    mockPrisma.partnerMeetingRequest.findMany.mockResolvedValue([
      { id: "r1", applicationId: "a1", contactId: "c1" },
    ]);

    const result = await runPartnerRequestExpiry({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.partnerMeetingRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "Pending", startTime: { lt: NOW } },
        take: 200,
      }),
    );
    expect(mockPrisma.partnerMeetingRequest.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { status: "Expired" },
    });
    expect(mockLogActivity).toHaveBeenCalledWith(prisma, {
      applicationId: "a1",
      contactId: "c1",
      type: "MeetingRequestDeclined",
      body: "Request expired",
      metadata: { requestId: "r1", expired: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "partner.meeting_request.expired",
      entityId: "r1",
      actor: { kind: "system" },
      data: { applicationId: "a1" },
    });
    expect(result.items).toBe(1);
  });

  it("emits nothing when an expiry write throws", async () => {
    mockPrisma.partnerMeetingRequest.findMany.mockResolvedValue([{ id: "r1", applicationId: "a1", contactId: "c1" }]);
    mockPrisma.partnerMeetingRequest.update.mockRejectedValue(new Error("boom"));
    const result = await runPartnerRequestExpiry({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(result).toMatchObject({ items: 0, failed: 1 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("handles a request with no applicationId (project-page request)", async () => {
    mockPrisma.partnerMeetingRequest.findMany.mockResolvedValue([
      { id: "r2", applicationId: null, contactId: "c2" },
    ]);

    const result = await runPartnerRequestExpiry({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockLogActivity).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ applicationId: null, contactId: "c2" }),
    );
    expect(result.items).toBe(1);
  });

  it("no-ops when there are no expiring requests", async () => {
    const result = await runPartnerRequestExpiry({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockPrisma.partnerMeetingRequest.update).not.toHaveBeenCalled();
    expect(mockLogActivity).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("counts a request that fails to expire and still expires the rest", async () => {
    mockPrisma.partnerMeetingRequest.findMany.mockResolvedValue([
      { id: "r1", applicationId: "a1", contactId: "c1" },
      { id: "r2", applicationId: "a2", contactId: "c2" },
    ]);
    mockPrisma.partnerMeetingRequest.update.mockRejectedValueOnce(new Error("row locked"));

    const result = await runPartnerRequestExpiry({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.partnerMeetingRequest.update).toHaveBeenCalledTimes(2);
    expect(result.items).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors).toEqual(["request r1: row locked"]);
  });

  it("says so when the run stopped at the cap", async () => {
    mockPrisma.partnerMeetingRequest.findMany.mockResolvedValue(
      Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, applicationId: "a1", contactId: null })),
    );

    const result = await runPartnerRequestExpiry({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(result.items).toBe(200);
    expect(result.note).toBe("stopped at 200 requests; the rest run next time");
  });
});
