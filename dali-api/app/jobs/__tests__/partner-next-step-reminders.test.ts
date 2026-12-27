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
import { runPartnerNextStepReminders } from "~/jobs/partner-next-step-reminders.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockNotifyPartners = notifyPartners as unknown as ReturnType<typeof vi.fn>;
const mockRoster = requirePartnerNotifyRecipients as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-10-06T15:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.partnerApplication.findMany.mockResolvedValue([]);
  mockNotifyPartners.mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 });
  mockRoster.mockResolvedValue(["core1"]);
});

describe("runPartnerNextStepReminders", () => {
  it("notifies for a card whose next step is due today, with a dedupKey keyed to the due instant", async () => {
    const dueAt = new Date("2026-10-06T09:00:00Z");
    mockPrisma.partnerApplication.findMany.mockResolvedValue([
      { id: "a1", title: "Acme", nextStep: "Send contract", nextStepDueAt: dueAt },
    ]);

    const result = await runPartnerNextStepReminders({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "partner.next_step_due",
        body: "Send contract",
        link: "/core/partners?application=a1",
        dedupKey: `partner-next-step:a1:${dueAt.toISOString()}`,
      }),
    );
    expect(result.items).toBe(1);
  });

  it("queries open stages with nextStepDueAt before tomorrow's UTC midnight", async () => {
    await runPartnerNextStepReminders({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockPrisma.partnerApplication.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          stage: { in: ["New", "Interview", "Deciding"] },
          nextStepDueAt: { not: null, lt: new Date("2026-10-07T00:00:00.000Z") },
        },
        take: 200,
      }),
    );
  });

  it("does not notify for a card with no nextStepDueAt due yet (excluded by the query)", async () => {
    mockPrisma.partnerApplication.findMany.mockResolvedValue([]);
    const result = await runPartnerNextStepReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockNotifyPartners).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  function card(id: string) {
    return { id, title: "Acme", nextStep: null, nextStepDueAt: new Date("2026-10-06T09:00:00Z") };
  }

  it("sends an empty body when the card has no next step text, and passes the roster", async () => {
    mockPrisma.partnerApplication.findMany.mockResolvedValue([card("a1")]);

    await runPartnerNextStepReminders({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).toHaveBeenCalledWith(expect.objectContaining({ body: "", recipientUserIds: ["core1"] }));
  });

  it("does not count a reminder already sent for this due time", async () => {
    mockPrisma.partnerApplication.findMany.mockResolvedValue([card("a1")]);
    mockNotifyPartners.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });

    const result = await runPartnerNextStepReminders({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(result.items).toBe(0);
    expect(result.failed).toBe(0);
  });

  it("throws when a next step is due and nobody is on the Core roster", async () => {
    mockPrisma.partnerApplication.findMany.mockResolvedValue([card("a1")]);
    mockRoster.mockRejectedValue(new Error("No Core members or partner leads to notify"));

    await expect(runPartnerNextStepReminders({ now: NOW, lastSuccessAt: null, settings: {} })).rejects.toThrow(
      "No Core members or partner leads to notify",
    );
  });

  it("does not look up the roster when nothing is due", async () => {
    await runPartnerNextStepReminders({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockRoster).not.toHaveBeenCalled();
  });

  it("counts a failed send and keeps going with the other cards", async () => {
    mockPrisma.partnerApplication.findMany.mockResolvedValue([card("a1"), card("a2")]);
    mockNotifyPartners.mockRejectedValueOnce(new Error("notify down"));

    const result = await runPartnerNextStepReminders({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockNotifyPartners).toHaveBeenCalledTimes(2);
    expect(result.items).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors).toEqual(["application a1: notify down"]);
  });
});
