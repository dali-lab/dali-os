import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  getAdminUserIdsFromEnv: vi.fn(() => []),
  getCoreAccessTermIds: vi.fn(async () => []),
}));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { getAdminUserIdsFromEnv, getCoreAccessTermIds } from "~/lib/roles";
import {
  partnerNotifyRecipients,
  notifyPartners,
  notifyPartnerContact,
  requirePartnerNotifyRecipients,
  notifyDelivered,
} from "~/partners/lib/partner-notify.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;
const mockEnvIds = getAdminUserIdsFromEnv as unknown as ReturnType<typeof vi.fn>;
const mockCycleTermIds = getCoreAccessTermIds as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  mockEnvIds.mockReturnValue([]);
  mockCycleTermIds.mockResolvedValue([]);
  mockPrisma.adminMembership.findMany.mockResolvedValue([]);
  mockPrisma.coreAssignment.findMany.mockResolvedValue([]);
  mockNotify.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });
});

describe("partnerNotifyRecipients", () => {
  it("reaches only the active cycle's partner leads when any hold the title", async () => {
    mockEnvIds.mockReturnValue(["env1"]);
    mockCycleTermIds.mockResolvedValue(["t1"]);
    mockPrisma.coreAssignment.findMany.mockResolvedValue([
      { userId: "lead1" },
      { userId: "lead2" },
      { userId: "lead1" },
    ]);

    const ids = await partnerNotifyRecipients();

    expect(mockPrisma.coreAssignment.findMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.coreAssignment.findMany).toHaveBeenCalledWith({
      where: {
        termId: { in: ["t1"] },
        user: { membershipStatus: { not: "Alumni" } },
        leadTitle: { contains: "partner", mode: "insensitive" },
      },
      select: { userId: true },
    });
    expect(mockPrisma.adminMembership.findMany).not.toHaveBeenCalled();
    expect(ids.sort()).toEqual(["lead1", "lead2"]);
  });

  it("falls back to env admins, AdminMembership, and the active cycle's CoreAssignment rows when no partner lead exists", async () => {
    mockEnvIds.mockReturnValue(["env1"]);
    mockCycleTermIds.mockResolvedValue(["t1"]);
    mockPrisma.adminMembership.findMany.mockResolvedValue([{ userId: "admin1" }]);
    mockPrisma.coreAssignment.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ userId: "core1" }, { userId: "admin1" }]);

    const ids = await partnerNotifyRecipients();

    expect(mockPrisma.coreAssignment.findMany).toHaveBeenNthCalledWith(2, {
      where: { termId: { in: ["t1"] }, user: { membershipStatus: { not: "Alumni" } } },
      select: { userId: true },
    });
    expect([...new Set(ids)].sort()).toEqual(["admin1", "core1", "env1"]);
  });

  it("skips the CoreAssignment queries when no cycle terms are active", async () => {
    mockCycleTermIds.mockResolvedValue([]);
    await partnerNotifyRecipients();
    expect(mockPrisma.coreAssignment.findMany).not.toHaveBeenCalled();
  });
});

describe("notifyPartners", () => {
  it("fans out to every Core recipient via notify()", async () => {
    mockPrisma.adminMembership.findMany.mockResolvedValue([{ userId: "u1" }]);
    mockPrisma.coreAssignment.findMany.mockResolvedValue([]);
    mockCycleTermIds.mockResolvedValue([]);

    await notifyPartners({
      eventType: "partner.stale",
      title: "Acme has gone quiet",
      body: "No activity in 14+ days.",
      link: "/core/partners?application=a1",
      dedupKey: "partner-stale:a1:2026-W40",
    });

    expect(mockNotify).toHaveBeenCalledWith({
      eventType: "partner.stale",
      createdByUserId: null,
      message: {
        title: "Acme has gone quiet",
        body: "No activity in 14+ days.",
        link: "/core/partners?application=a1",
        dedupKey: "partner-stale:a1:2026-W40",
      },
      recipients: [{ userId: "u1" }],
    });
  });

  it("no-ops without calling notify() when there are no Core recipients", async () => {
    const result = await notifyPartners({ eventType: "partner.stale", title: "x" });
    expect(mockNotify).not.toHaveBeenCalled();
    expect(result).toEqual({ inApp: 0, emailed: 0, slackDmed: 0 });
  });
});

describe("notifyPartnerContact", () => {
  const base = { eventType: "partner.sow_shared" as const, title: "T", body: "B", link: "/partner/applications/a1" };

  it("notifies the contact's account by userId", async () => {
    await notifyPartnerContact({ ...base, contact: { userId: "u9" } });
    expect(mockNotify).toHaveBeenCalledWith({
      eventType: "partner.sow_shared",
      message: { title: "T", body: "B", link: "/partner/applications/a1" },
      recipients: [{ userId: "u9" }],
    });
    expect(mockPrisma.partnerContact.findUnique).not.toHaveBeenCalled();
  });

  it("looks the account up by lowercased email when no userId is given", async () => {
    mockPrisma.partnerContact.findUnique.mockResolvedValue({ userId: "u3" });
    await notifyPartnerContact({ ...base, contact: { email: "Ada@Acme.com" } });
    expect(mockPrisma.partnerContact.findUnique).toHaveBeenCalledWith({
      where: { email: "ada@acme.com" },
      select: { userId: true },
    });
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ recipients: [{ userId: "u3" }] }));
  });

  it("skips when the contact has no account", async () => {
    mockPrisma.partnerContact.findUnique.mockResolvedValue({ userId: null });
    const result = await notifyPartnerContact({ ...base, contact: { email: "ada@acme.com" } });
    expect(mockNotify).not.toHaveBeenCalled();
    expect(result).toEqual({ inApp: 0, emailed: 0, slackDmed: 0 });
  });

  it("skips when the contact is unknown", async () => {
    mockPrisma.partnerContact.findUnique.mockResolvedValue(null);
    await notifyPartnerContact({ ...base, contact: { email: "x@y.com" } });
    expect(mockNotify).not.toHaveBeenCalled();
  });
});

describe("requirePartnerNotifyRecipients", () => {
  it("throws when nobody would receive partner notifications", async () => {
    await expect(requirePartnerNotifyRecipients()).rejects.toThrow("No Core members or partner leads to notify");
  });

  it("returns the roster when someone would", async () => {
    mockEnvIds.mockReturnValue(["env1"]);
    await expect(requirePartnerNotifyRecipients()).resolves.toEqual(["env1"]);
  });
});

describe("notifyPartners with a precomputed roster", () => {
  it("notifies the given users without querying the roster", async () => {
    await notifyPartners({ eventType: "partner.stale", title: "T", recipientUserIds: ["u1", "u2"] });

    expect(mockPrisma.adminMembership.findMany).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({ recipients: [{ userId: "u1" }, { userId: "u2" }] }),
    );
  });
});

describe("notifyDelivered", () => {
  it("is true when any channel delivered and false when everything was deduped", () => {
    expect(notifyDelivered({ inApp: 0, emailed: 0, slackDmed: 0 })).toBe(false);
    expect(notifyDelivered({ inApp: 0, emailed: 0, slackDmed: 1 })).toBe(true);
  });
});
