import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  writeAuditEvent: vi.fn(),
  notify: vi.fn(),
  db: { apiKey: { findMany: vi.fn(), updateMany: vi.fn() }, auditLog: { findMany: vi.fn() } },
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.db }));
vi.mock("~/lib/audit", () => ({ writeAuditEvent: h.writeAuditEvent }));
vi.mock("~/lib/notify.server", () => ({ notify: h.notify }));

import { jobFailures, type JobFailures } from "~/lib/job-failures.server";
import { REMINDER_LEAD_MS, auditExpiredKeys, remindExpiringKeys } from "~/lib/api-key-expiry.server";

const db = h.db;
const NOW = new Date("2026-12-04T12:00:00Z");

let failures: JobFailures;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  failures = jobFailures("developer-access-sweep");
  db.apiKey.updateMany.mockResolvedValue({ count: 1 });
});

describe("remindExpiringKeys", () => {
  const key = { id: "k1", name: "CI bot", expiresAt: new Date("2026-12-09T12:00:00Z"), userId: "u1", serviceAccount: null };

  it("looks only at live keys expiring within a week that haven't been reminded", async () => {
    db.apiKey.findMany.mockResolvedValue([]);
    await remindExpiringKeys(NOW, failures);
    expect(db.apiKey.findMany.mock.calls[0][0].where).toEqual({
      revokedAt: null,
      expiryRemindedAt: null,
      expiresAt: { gt: NOW, lte: new Date(NOW.getTime() + REMINDER_LEAD_MS) },
    });
  });

  it("never reminds about a key with no expiry", async () => {
    db.apiKey.findMany.mockResolvedValue([{ ...key, expiresAt: null }]);
    expect(await remindExpiringKeys(NOW, failures)).toBe(0);
    expect(h.notify).not.toHaveBeenCalled();
    expect(db.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it("notifies a personal key's owner with the key name and date, and marks it reminded first", async () => {
    db.apiKey.findMany.mockResolvedValue([key]);
    expect(await remindExpiringKeys(NOW, failures)).toBe(1);
    expect(db.apiKey.updateMany).toHaveBeenCalledWith({ where: { id: "k1", expiryRemindedAt: null }, data: { expiryRemindedAt: NOW } });
    expect(h.notify).toHaveBeenCalledWith({
      eventType: "api-key.expiring",
      message: {
        vars: { itemTitle: "CI bot", when: "December 9" },
        link: "/settings/developer",
        dedupKey: "api-key-expiring:k1:2026-12-09T12:00:00.000Z",
      },
      recipients: [{ userId: "u1" }],
    });
  });

  it("notifies the responsible member for a service account key", async () => {
    db.apiKey.findMany.mockResolvedValue([{ ...key, userId: null, serviceAccount: { responsibleUserId: "u7", disabledAt: null } }]);
    await remindExpiringKeys(NOW, failures);
    expect(h.notify.mock.calls[0][0].recipients).toEqual([{ userId: "u7" }]);
  });

  it("skips keys of a turned-off account", async () => {
    db.apiKey.findMany.mockResolvedValue([{ ...key, userId: null, serviceAccount: { responsibleUserId: "u7", disabledAt: NOW } }]);
    expect(await remindExpiringKeys(NOW, failures)).toBe(0);
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("clears the mark and counts a failure when the notification fails, so the next run retries", async () => {
    db.apiKey.findMany.mockResolvedValue([key, { ...key, id: "k2" }]);
    h.notify.mockRejectedValueOnce(new Error("notify down"));
    expect(await remindExpiringKeys(NOW, failures)).toBe(1);
    expect(db.apiKey.updateMany).toHaveBeenCalledWith({ where: { id: "k1", expiryRemindedAt: NOW }, data: { expiryRemindedAt: null } });
    expect(failures.result()).toEqual({ failed: 1, errors: ["expiry reminder for key k1: notify down"] });
  });

  it("counts a failure when the mark cannot be written and keeps going", async () => {
    db.apiKey.findMany.mockResolvedValue([key, { ...key, id: "k2" }]);
    db.apiKey.updateMany.mockRejectedValueOnce(new Error("db down"));
    expect(await remindExpiringKeys(NOW, failures)).toBe(1);
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(failures.count).toBe(1);
  });

  it("does not remind twice when another run marked the key first", async () => {
    db.apiKey.findMany.mockResolvedValue([key]);
    db.apiKey.updateMany.mockResolvedValue({ count: 0 });
    expect(await remindExpiringKeys(NOW, failures)).toBe(0);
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
    expect(await auditExpiredKeys(NOW, failures)).toBe(1);
    expect(h.writeAuditEvent).toHaveBeenCalledTimes(1);
    expect(h.writeAuditEvent).toHaveBeenCalledWith({ action: "api_key.expire", targetId: "k1", metadata: { userId: "u1" } });
  });

  it("counts only audit rows that were written, and records the ones that failed", async () => {
    db.apiKey.findMany.mockResolvedValue([
      { id: "k1", userId: "u1", serviceAccountId: null },
      { id: "k2", userId: null, serviceAccountId: "sa1" },
    ]);
    db.auditLog.findMany.mockResolvedValue([]);
    h.writeAuditEvent.mockRejectedValueOnce(new Error("db down"));
    expect(await auditExpiredKeys(NOW, failures)).toBe(1);
    expect(h.writeAuditEvent).toHaveBeenCalledTimes(2);
    expect(failures.result()).toEqual({ failed: 1, errors: ["expiry audit for key k1: db down"] });
  });

  it("only considers unrevoked keys that expired recently", async () => {
    db.apiKey.findMany.mockResolvedValue([]);
    await auditExpiredKeys(NOW, failures);
    const where = db.apiKey.findMany.mock.calls[0][0].where;
    expect(where.revokedAt).toBeNull();
    expect(where.expiresAt.lte).toEqual(NOW);
    expect(where.expiresAt.gt).toBeInstanceOf(Date);
  });

  it("does nothing when nothing expired", async () => {
    db.apiKey.findMany.mockResolvedValue([]);
    expect(await auditExpiredKeys(NOW, failures)).toBe(0);
    expect(db.auditLog.findMany).not.toHaveBeenCalled();
  });
});
