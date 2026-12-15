import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: {
    user: { create: vi.fn(), findMany: vi.fn() },
    serviceAccount: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    project: { findUnique: vi.fn() },
    apiKey: { updateMany: vi.fn() },
    webhookSubscription: { updateMany: vi.fn() },
    dALIMember: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
  isAdmin: vi.fn(),
  isCurrentMember: vi.fn(),
  logAuditEvent: vi.fn(),
  notify: vi.fn(),
  adminRecipientIds: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.db }));
vi.mock("~/lib/roles", () => ({ isAdmin: h.isAdmin, isCurrentMember: h.isCurrentMember }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: h.logAuditEvent }));
vi.mock("~/lib/notify.server", () => ({ notify: h.notify }));
vi.mock("~/lib/promotion-notify.server", () => ({ adminRecipientIds: h.adminRecipientIds }));

import {
  createServiceAccount,
  disableAccountsOfOffboardedMembers,
  disableServiceAccount,
  listServiceAccounts,
  updateServiceAccount,
} from "~/lib/service-accounts.server";
import { jobFailures } from "~/lib/job-failures.server";

const db = h.db;

const input = {
  actorUserId: "admin1",
  name: "Kiosk",
  description: "Room display",
  policy: "member_read" as const,
  responsibleUserId: "u1",
};

beforeEach(() => {
  vi.resetAllMocks();
  h.isAdmin.mockResolvedValue(true);
  h.isCurrentMember.mockResolvedValue(true);
  h.adminRecipientIds.mockResolvedValue(["admin1", "admin2"]);
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.user.create.mockResolvedValue({ id: "svc1" });
  db.serviceAccount.create.mockResolvedValue({ id: "sa1", userId: "svc1" });
  db.project.findUnique.mockResolvedValue({ id: "p1" });
  db.apiKey.updateMany.mockResolvedValue({ count: 0 });
});

describe("createServiceAccount", () => {
  it("creates a backing service user with no email or net id, then the account", async () => {
    expect(await createServiceAccount(input)).toEqual({ id: "sa1", userId: "svc1" });
    const user = db.user.create.mock.calls[0][0].data;
    expect(user).toMatchObject({ isService: true, firstName: "Kiosk", netId: null, daliEmail: null, dartmouthEmail: null, personalEmail: null, email: null });
    expect(db.serviceAccount.create.mock.calls[0][0].data).toMatchObject({
      userId: "svc1",
      name: "Kiosk",
      policy: "member_read",
      projectId: null,
      responsibleUserId: "u1",
      createdById: "admin1",
    });
  });

  it("creates no DALIMember row", async () => {
    await createServiceAccount(input);
    expect(Object.keys(db.user.create.mock.calls[0][0].data)).not.toContain("daliMember");
  });

  it("audits the creation", async () => {
    await createServiceAccount(input);
    expect(h.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "service_account.create", userId: "admin1", targetId: "sa1" }),
    );
  });

  it("is for admins only", async () => {
    h.isAdmin.mockResolvedValue(false);
    await expect(createServiceAccount(input)).rejects.toMatchObject({ status: 403 });
    expect(db.user.create).not.toHaveBeenCalled();
  });

  it("needs a current member as the responsible person", async () => {
    h.isCurrentMember.mockResolvedValue(false);
    await expect(createServiceAccount(input)).rejects.toMatchObject({ status: 400 });
  });

  it("requires a real project for the project policy and refuses one for the others", async () => {
    await expect(createServiceAccount({ ...input, policy: "project" })).rejects.toMatchObject({ status: 400 });
    db.project.findUnique.mockResolvedValueOnce(null);
    await expect(createServiceAccount({ ...input, policy: "project", projectId: "nope" })).rejects.toMatchObject({ status: 400 });
    await expect(createServiceAccount({ ...input, projectId: "p1" })).rejects.toMatchObject({ status: 400 });
    await expect(createServiceAccount({ ...input, policy: "project", projectId: "p1" })).resolves.toBeTruthy();
  });

  it("refuses an empty name and an unknown policy", async () => {
    await expect(createServiceAccount({ ...input, name: " " })).rejects.toMatchObject({ status: 400 });
    await expect(createServiceAccount({ ...input, policy: "admin" as never })).rejects.toMatchObject({ status: 400 });
  });
});

describe("updateServiceAccount", () => {
  const current = {
    id: "sa1",
    name: "Kiosk",
    description: "",
    policy: "project",
    projectId: "p1",
    responsibleUserId: "u1",
    disabledAt: null,
  };
  beforeEach(() => db.serviceAccount.findUnique.mockResolvedValue(current));

  it("turns off the account's webhooks when it is switched off from the edit form", async () => {
    await updateServiceAccount({ id: "sa1", actorUserId: "admin1", enabled: false });
    expect(db.webhookSubscription.updateMany).toHaveBeenCalledWith({
      where: { serviceAccountId: "sa1", disabledAt: null },
      data: { disabledAt: expect.any(Date), disabledReason: "account_disabled" },
    });
  });

  it("is for admins only", async () => {
    h.isAdmin.mockResolvedValue(false);
    await expect(updateServiceAccount({ id: "sa1", actorUserId: "u9", name: "x" })).rejects.toMatchObject({ status: 403 });
  });

  it("revokes write keys when a project account moves to member_read", async () => {
    await updateServiceAccount({ id: "sa1", actorUserId: "admin1", policy: "member_read" });
    expect(db.serviceAccount.update.mock.calls[0][0].data).toMatchObject({ policy: "member_read", projectId: null });
    expect(db.apiKey.updateMany).toHaveBeenCalledWith({
      where: { serviceAccountId: "sa1", revokedAt: null, scopes: { has: "mcp:write" } },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it("revokes every key when the policy moves to or from public_site", async () => {
    await updateServiceAccount({ id: "sa1", actorUserId: "admin1", policy: "public_site" });
    expect(db.apiKey.updateMany).toHaveBeenCalledWith({ where: { serviceAccountId: "sa1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });

  it("keeps keys when only the name changes", async () => {
    await updateServiceAccount({ id: "sa1", actorUserId: "admin1", name: "Kiosk v2" });
    expect(db.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it("checks the responsible person only when it changes or the account is turned back on", async () => {
    h.isCurrentMember.mockResolvedValue(false);
    await expect(updateServiceAccount({ id: "sa1", actorUserId: "admin1", name: "x" })).resolves.toBeUndefined();
    await expect(updateServiceAccount({ id: "sa1", actorUserId: "admin1", responsibleUserId: "u2" })).rejects.toMatchObject({ status: 400 });
    db.serviceAccount.findUnique.mockResolvedValue({ ...current, disabledAt: new Date() });
    await expect(updateServiceAccount({ id: "sa1", actorUserId: "admin1", enabled: true })).rejects.toMatchObject({ status: 400 });
  });

  it("turns an account back on and audits the change", async () => {
    db.serviceAccount.findUnique.mockResolvedValue({ ...current, disabledAt: new Date() });
    await updateServiceAccount({ id: "sa1", actorUserId: "admin1", enabled: true });
    expect(db.serviceAccount.update.mock.calls[0][0].data.disabledAt).toBeNull();
    expect(h.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "service_account.update", metadata: { enabled: true } }),
    );
  });

  it("reports an unknown account", async () => {
    db.serviceAccount.findUnique.mockResolvedValue(null);
    await expect(updateServiceAccount({ id: "nope", actorUserId: "admin1", name: "x" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("disableServiceAccount", () => {
  it("disables once and audits it", async () => {
    db.serviceAccount.updateMany.mockResolvedValue({ count: 1 });
    expect(await disableServiceAccount({ id: "sa1", actorUserId: "admin1" })).toBe(true);
    expect(db.serviceAccount.updateMany).toHaveBeenCalledWith({ where: { id: "sa1", disabledAt: null }, data: { disabledAt: expect.any(Date) } });
    expect(h.logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "service_account.disable" }));
  });

  it("turns off the account's webhooks with it", async () => {
    db.serviceAccount.updateMany.mockResolvedValue({ count: 1 });
    await disableServiceAccount({ id: "sa1", actorUserId: "admin1" });
    expect(db.webhookSubscription.updateMany).toHaveBeenCalledWith({
      where: { serviceAccountId: "sa1", disabledAt: null },
      data: { disabledAt: expect.any(Date), disabledReason: "account_disabled" },
    });
  });

  it("does nothing for an account that is already off", async () => {
    db.serviceAccount.updateMany.mockResolvedValue({ count: 0 });
    expect(await disableServiceAccount({ id: "sa1", actorUserId: "admin1" })).toBe(false);
    expect(h.logAuditEvent).not.toHaveBeenCalled();
    expect(db.webhookSubscription.updateMany).not.toHaveBeenCalled();
  });

  it("is for admins unless the system does it", async () => {
    h.isAdmin.mockResolvedValue(false);
    await expect(disableServiceAccount({ id: "sa1", actorUserId: "u1" })).rejects.toMatchObject({ status: 403 });
    db.serviceAccount.updateMany.mockResolvedValue({ count: 1 });
    expect(await disableServiceAccount({ id: "sa1", actorUserId: null, reason: "owner_offboarded" })).toBe(true);
  });
});

describe("listServiceAccounts", () => {
  it("is for admins only", async () => {
    h.isAdmin.mockResolvedValue(false);
    await expect(listServiceAccounts("u1")).rejects.toMatchObject({ status: 403 });
  });

  it("names the responsible member and counts active keys and webhooks", async () => {
    db.serviceAccount.findMany.mockResolvedValue([
      {
        id: "sa1",
        userId: "svc1",
        name: "Kiosk",
        description: "",
        policy: "member_read",
        projectId: null,
        project: null,
        responsibleUserId: "u1",
        createdAt: new Date(),
        disabledAt: null,
        _count: { webhookSubscriptions: 2 },
        apiKeys: [{ id: "k1" }],
      },
    ]);
    db.user.findMany.mockResolvedValue([{ id: "u1", firstName: "Ada", lastName: "Lovelace" }]);
    expect(await listServiceAccounts("admin1")).toEqual([
      expect.objectContaining({ id: "sa1", responsibleName: "Ada Lovelace", activeKeyCount: 1, webhookCount: 2 }),
    ]);
  });
});

describe("off-boarding", () => {
  it("turns off accounts whose responsible member has no member row and tells admins", async () => {
    db.serviceAccount.findMany.mockResolvedValue([
      { id: "sa1", name: "Kiosk", responsibleUserId: "gone" },
      { id: "sa2", name: "Bot", responsibleUserId: "u1" },
    ]);
    db.dALIMember.findMany.mockResolvedValue([{ userId: "u1" }]);
    db.serviceAccount.updateMany.mockResolvedValue({ count: 1 });
    expect(await disableAccountsOfOffboardedMembers(jobFailures("developer-access-sweep"))).toBe(1);
    expect(db.serviceAccount.updateMany).toHaveBeenCalledTimes(1);
    expect(db.serviceAccount.updateMany.mock.calls[0][0].where).toEqual({ id: "sa1", disabledAt: null });
    expect(h.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "service_account.disable", userId: null, metadata: { reason: "owner_offboarded" } }),
    );
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "service-account.disabled",
        message: expect.objectContaining({ vars: { itemTitle: "Kiosk" } }),
        recipients: [{ userId: "admin1" }, { userId: "admin2" }],
      }),
    );
  });

  it("does nothing when every responsible member is still a member", async () => {
    db.serviceAccount.findMany.mockResolvedValue([{ id: "sa2", name: "Bot", responsibleUserId: "u1" }]);
    db.dALIMember.findMany.mockResolvedValue([{ userId: "u1" }]);
    expect(await disableAccountsOfOffboardedMembers(jobFailures("developer-access-sweep"))).toBe(0);
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("does not notify twice for an account another run already turned off", async () => {
    db.serviceAccount.findMany.mockResolvedValue([{ id: "sa1", name: "Kiosk", responsibleUserId: "gone" }]);
    db.dALIMember.findMany.mockResolvedValue([]);
    db.serviceAccount.updateMany.mockResolvedValue({ count: 0 });
    expect(await disableAccountsOfOffboardedMembers(jobFailures("developer-access-sweep"))).toBe(0);
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("still counts a turned-off account when its notice fails, and records the notice failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.serviceAccount.findMany.mockResolvedValue([
      { id: "sa1", name: "Kiosk", responsibleUserId: "gone" },
      { id: "sa2", name: "Bot", responsibleUserId: "gone" },
    ]);
    db.dALIMember.findMany.mockResolvedValue([]);
    db.serviceAccount.updateMany.mockResolvedValue({ count: 1 });
    h.notify.mockRejectedValueOnce(new Error("notify down"));
    const failures = jobFailures("developer-access-sweep");
    expect(await disableAccountsOfOffboardedMembers(failures)).toBe(2);
    expect(h.notify).toHaveBeenCalledTimes(2);
    expect(failures.result()).toEqual({ failed: 1, errors: ["notice for service account sa1: notify down"] });
  });

  it("records an account that could not be turned off and keeps going", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.serviceAccount.findMany.mockResolvedValue([
      { id: "sa1", name: "Kiosk", responsibleUserId: "gone" },
      { id: "sa2", name: "Bot", responsibleUserId: "gone" },
    ]);
    db.dALIMember.findMany.mockResolvedValue([]);
    db.serviceAccount.updateMany.mockRejectedValueOnce(new Error("db down")).mockResolvedValueOnce({ count: 1 });
    const failures = jobFailures("developer-access-sweep");
    expect(await disableAccountsOfOffboardedMembers(failures)).toBe(1);
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(failures.result()).toEqual({ failed: 1, errors: ["turning off service account sa1: db down"] });
  });
});
