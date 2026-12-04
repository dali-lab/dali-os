import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  logAuditEvent: vi.fn(),
  notify: vi.fn(),
  db: { apiKey: { findMany: vi.fn(), updateMany: vi.fn() }, auditLog: { findMany: vi.fn() } },
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.db }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: h.logAuditEvent }));
vi.mock("~/lib/notify.server", () => ({ notify: h.notify }));

import { REMINDER_LEAD_MS, auditExpiredKeys, remindExpiringKeys } from "~/lib/api-key-expiry.server";

const db = h.db;
const NOW = new Date("2026-12-04T12:00:00Z");

beforeEach(() => {
  vi.resetAllMocks();
  db.apiKey.updateMany.mockResolvedValue({ count: 1 });
});

describe("remindExpiringKeys", () => {
  const key = { id: "k1", name: "CI bot", expiresAt: new Date("2026-12-09T12:00:00Z"), userId: "u1", serviceAccount: null };

  it("looks only at live keys expiring within a week that haven't been reminded", async () => {
    db.apiKey.findMany.mockResolvedValue([]);
    await remindExpiringKeys(NOW);
    expect(db.apiKey.findMany.mock.calls[0][0].where).toEqual({
      revokedAt: null,
      expiryRemindedAt: null,
      expiresAt: { gt: NOW, lte: new Date(NOW.getTime() + REMINDER_LEAD_MS) },
    });
  });

  it("never reminds about a key with no expiry", async () => {
    db.apiKey.findMany.mockResolvedValue([{ ...key, expiresAt: null }]);
    expect(await remindExpiringKeys(NOW)).toBe(0);
    expect(h.notify).not.toHaveBeenCalled();
    expect(db.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it("notifies a personal key's owner with the key name and date, and marks it reminded first", async () => {
    db.apiKey.findMany.mockResolvedValue([key]);
    expect(await remindExpiringKeys(NOW)).toBe(1);
    expect(db.apiKey.updateMany).toHaveBeenCalledWith({ where: { id: "k1", expiryRemindedAt: null }, data: { expiryRemindedAt: NOW } });
    expect(h.notify).toHaveBeenCalledWith({
      eventType: "api-key.expiring",
      message: { vars: { itemTitle: "CI bot", when: "December 9" }, link: "/settings/developer" },
      recipients: [{ userId: "u1" }],
    });
  });

  it("notifies the responsible member for a service account key", async () => {
    db.apiKey.findMany.mockResolvedValue([{ ...key, userId: null, serviceAccount: { responsibleUserId: "u7", disabledAt: null } }]);
    await remindExpiringKeys(NOW);
    expect(h.notify.mock.calls[0][0].recipients).toEqual([{ userId: "u7" }]);
  });

  it("skips keys of a turned-off account", async () => {
    db.apiKey.findMany.mockResolvedValue([{ ...key, userId: null, serviceAccount: { responsibleUserId: "u7", disabledAt: NOW } }]);
    expect(await remindExpiringKeys(NOW)).toBe(0);
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("does not remind twice when another run marked the key first", async () => {
    db.apiKey.findMany.mockResolvedValue([key]);
    db.apiKey.updateMany.mockResolvedValue({ count: 0 });
    expect(await remindExpiringKeys(NOW)).toBe(0);
    expect(h.notify).not.toHaveBeenCalled();
  });
});

describe("auditExpiredKeys", () => {
  it("writes api_key.expire once for each newly expired key", async () => {
    db.apiKey.findMany.mockResolvedValue([
      { id: "k1", userId: "u1", serviceAccountId: null },
      { id: "k2", userId: null, serviceAccountId: "sa1" },
    ]);
    db.auditLog.findMany.mockResolvedValue([{ targetId: "k2" }]);
    expect(await auditExpiredKeys(NOW)).toBe(1);
    expect(h.logAuditEvent).toHaveBeenCalledTimes(1);
    expect(h.logAuditEvent).toHaveBeenCalledWith({ action: "api_key.expire", targetId: "k1", metadata: { userId: "u1" } });
  });

  it("only considers unrevoked keys that expired recently", async () => {
    db.apiKey.findMany.mockResolvedValue([]);
    await auditExpiredKeys(NOW);
    const where = db.apiKey.findMany.mock.calls[0][0].where;
    expect(where.revokedAt).toBeNull();
    expect(where.expiresAt.lte).toEqual(NOW);
    expect(where.expiresAt.gt).toBeInstanceOf(Date);
  });

  it("does nothing when nothing expired", async () => {
    db.apiKey.findMany.mockResolvedValue([]);
    expect(await auditExpiredKeys(NOW)).toBe(0);
    expect(db.auditLog.findMany).not.toHaveBeenCalled();
  });
});
