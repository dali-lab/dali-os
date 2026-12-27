import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-notify.server", () => ({
  notifyPartners: vi.fn(),
  requirePartnerNotifyRecipients: vi.fn(),
  notifyDelivered: (r: { inApp: number; emailed: number; slackDmed: number }) =>
    r.inApp + r.emailed + r.slackDmed > 0,
}));

import { prisma } from "~/lib/db.server";
import { notifyPartners, requirePartnerNotifyRecipients } from "~/partners/lib/partner-notify.server";
import { runPartnerRenewalSweep } from "~/jobs/partner-renewal-sweep.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockNotifyPartners = notifyPartners as unknown as ReturnType<typeof vi.fn>;
const mockRoster = requirePartnerNotifyRecipients as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-10-06T12:00:00Z");

function link(overrides: Record<string, unknown> = {}) {
  return {
    id: "pp1",
    partnerOrgId: "org1",
    project: {
      id: "proj1",
      name: "Project Alpha",
      projectTerms: [
        {
          term: {
            id: "term1",
            sortKey: 262,
            endDate: new Date("2026-10-20T00:00:00Z"), // within 30 days
          },
        },
      ],
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.projectTermStatus ??= { findFirst: vi.fn() };
  mockPrisma.term.findFirst.mockResolvedValue({ id: "term2" });
  mockPrisma.projectTermStatus.findFirst.mockResolvedValue(null);
  mockPrisma.projectPartner.findMany.mockResolvedValue([]);
  mockPrisma.partnerOrg.findUnique.mockResolvedValue({ name: "Acme Co" });
  mockNotifyPartners.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
  mockRoster.mockResolvedValue(["core1"]);
});

describe("runPartnerRenewalSweep", () => {
  it("sends a reminder linked to Renewals when the latest term ends within 30 days and no decision exists", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([link()]);

    const result = await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).toHaveBeenCalledWith({
      eventType: "partner.renewal_due",
      title: "Renewal decision due: Project Alpha",
      body: "Acme Co's project ends Oct 20. Decide in Renewals.",
      link: "/core/partners/renewals",
      dedupKey: "partner-renewal:pp1:term1",
      recipientUserIds: ["core1"],
    });
    expect(result.items).toBe(1);
  });

  it("creates no application", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([link()]);

    await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.partnerApplication.create).not.toHaveBeenCalled();
  });

  it("skips a project that already has a decision for the following term", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([link()]);
    mockPrisma.projectTermStatus.findFirst.mockResolvedValue({ id: "status1" });

    const result = await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.projectTermStatus.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: "proj1", termId: "term2" } }),
    );
    expect(mockNotifyPartners).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("skips a project whose latest term ends beyond the 30-day horizon", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([
      link({
        project: {
          id: "proj1",
          name: "Project Alpha",
          projectTerms: [
            { term: { id: "term1", sortKey: 262, endDate: new Date("2027-01-01T00:00:00Z") } },
          ],
        },
      }),
    ]);

    const result = await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("skips a project whose latest term already ended", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([
      link({
        project: {
          id: "proj1",
          name: "Project Alpha",
          projectTerms: [
            { term: { id: "term1", sortKey: 262, endDate: new Date("2026-01-01T00:00:00Z") } },
          ],
        },
      }),
    ]);

    const result = await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("picks the latest-sortKey term when a project has several planned terms", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([
      link({
        project: {
          id: "proj1",
          name: "Project Alpha",
          projectTerms: [
            { term: { id: "term-old", sortKey: 251, endDate: new Date("2026-01-01T00:00:00Z") } },
            { term: { id: "term-new", sortKey: 262, endDate: new Date("2026-10-20T00:00:00Z") } },
          ],
        },
      }),
    ]);

    await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).toHaveBeenCalledWith(
      expect.objectContaining({ dedupKey: "partner-renewal:pp1:term-new" }),
    );
  });

  it("does not count a reminder that was already sent for this term", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([link()]);
    mockNotifyPartners.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });

    const result = await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).toHaveBeenCalledTimes(1);
    expect(result.items).toBe(0);
    expect(result.failed).toBe(0);
  });

  it("counts a reminder delivered only by email", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([link()]);
    mockNotifyPartners.mockResolvedValue({ inApp: 0, emailed: 1, slackDmed: 0 });

    const result = await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(result.items).toBe(1);
  });

  it("throws when a reminder is due and nobody is on the Core roster", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([link()]);
    mockRoster.mockRejectedValue(new Error("No Core members or partner leads to notify"));

    await expect(runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} })).rejects.toThrow(
      "No Core members or partner leads to notify",
    );
    expect(mockNotifyPartners).not.toHaveBeenCalled();
  });

  it("does not look up the roster when nothing is due", async () => {
    const result = await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockRoster).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("counts a failed lookup or send and keeps going with the other projects", async () => {
    mockPrisma.projectPartner.findMany.mockResolvedValue([
      link({ id: "pp1", partnerOrgId: "org-broken" }),
      link({ id: "pp2" }),
      link({ id: "pp3" }),
    ]);
    mockPrisma.partnerOrg.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === "org-broken") throw new Error("db hiccup");
      return { name: "Acme Co" };
    });
    mockNotifyPartners
      .mockRejectedValueOnce(new Error("notify down"))
      .mockResolvedValueOnce({ inApp: 1, emailed: 0, slackDmed: 0 });

    const result = await runPartnerRenewalSweep({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).toHaveBeenCalledTimes(2);
    expect(result.items).toBe(1);
    expect(result.failed).toBe(2);
    expect(result.errors).toEqual(["partner link pp1: db hiccup", "partner link pp2: notify down"]);
  });
});
