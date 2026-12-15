import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  partnerOrg: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
  partnerContact: { upsert: vi.fn() },
  partnerMembership: { create: vi.fn(), updateMany: vi.fn() },
  projectPartner: { updateMany: vi.fn(), deleteMany: vi.fn() },
  partnerApplication: { updateMany: vi.fn() },
  partnerActivity: { updateMany: vi.fn() },
  partnerInvite: { updateMany: vi.fn(), deleteMany: vi.fn() },
  partnerInvoice: { updateMany: vi.fn() },
}));
const db = vi.hoisted(() => ({
  partnerOrg: { findUnique: vi.fn() },
  partnerMembership: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
  projectPartner: { findMany: vi.fn(), count: vi.fn() },
  partnerApplication: { count: vi.fn() },
  partnerInvite: { count: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../partner-activity.server", () => ({ logPartnerActivity: vi.fn() }));
vi.mock("../partner-contact-records.server", () => ({ upsertPartnerContactByEmail: vi.fn() }));

import { emit } from "~/lib/events/emit.server";
import { upsertPartnerContactByEmail } from "../partner-contact-records.server";
import {
  createPartnerOrg,
  deletePartnerOrg,
  mergePartnerOrgs,
  movePartnerMember,
  updatePartnerOrg,
} from "../partner-org-records.server";

const request = new Request("https://x.test");
const ctx = { actorUserId: "core-1", request };
const actor = { kind: "member", userId: "core-1" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(tx));
  tx.partnerOrg.create.mockResolvedValue({ id: "o1", name: "Acme" });
  tx.partnerOrg.updateMany.mockResolvedValue({ count: 1 });
  vi.mocked(upsertPartnerContactByEmail).mockResolvedValue({ id: "c1" });
  tx.partnerMembership.create.mockResolvedValue({ id: "m1" });
});

describe("createPartnerOrg", () => {
  it("creates a plain org and emits partner.org.created with the audit via", async () => {
    expect(await createPartnerOrg({ name: "Acme", website: "acme.com", isIndividual: false, via: "core" }, ctx)).toEqual({
      id: "o1",
      name: "Acme",
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "partner.org.created",
      entityId: "o1",
      actor,
      data: { isIndividual: false },
      request,
      auditMetadata: { via: "core" },
    });
  });

  it("sets up the contact, membership and primary contact for an individual, emitting both events", async () => {
    await createPartnerOrg({ name: "Ada", isIndividual: true, contact: { email: "a@b.org", name: "Ada" } }, ctx);
    expect(upsertPartnerContactByEmail).toHaveBeenCalledWith(
      { email: "a@b.org", create: { name: "Ada" }, update: { name: "Ada" } },
      ctx,
      tx,
    );
    expect(tx.partnerOrg.update).toHaveBeenCalledWith({ where: { id: "o1" }, data: { primaryContactId: "m1" } });
    expect(vi.mocked(emit).mock.calls.map((c) => c[1].type)).toEqual(["partner.org.created", "partner.member.added"]);
  });

  it("reuses an existing contact", async () => {
    await createPartnerOrg({ name: "Ada", isIndividual: true, contact: { contactId: "c9" } }, ctx);
    expect(upsertPartnerContactByEmail).not.toHaveBeenCalled();
    expect(tx.partnerMembership.create).toHaveBeenCalledWith({ data: { contactId: "c9", orgId: "o1" }, select: { id: true } });
  });

  it("emits nothing when the create throws, and uses a passed transaction", async () => {
    tx.partnerOrg.create.mockRejectedValue(new Error("boom"));
    await expect(createPartnerOrg({ name: "X", isIndividual: false }, ctx)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    tx.partnerOrg.create.mockResolvedValue({ id: "o2", name: "X" });
    db.$transaction.mockClear();
    await createPartnerOrg({ name: "X", isIndividual: false }, ctx, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("updatePartnerOrg", () => {
  it("emits the sorted field names", async () => {
    expect(await updatePartnerOrg("o1", { website: null, name: "A" }, ctx)).toBe(true);
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "partner.org.updated",
      entityId: "o1",
      actor,
      data: { fields: ["name", "website"] },
      request,
      auditMetadata: undefined,
    });
  });

  it("returns false and emits nothing when the org is gone", async () => {
    tx.partnerOrg.updateMany.mockResolvedValue({ count: 0 });
    expect(await updatePartnerOrg("gone", { name: "A" }, ctx)).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("mergePartnerOrgs", () => {
  it("refuses the same org and a missing org, naming which is missing", async () => {
    expect(await mergePartnerOrgs({ orgId: "a", survivorOrgId: "a" }, ctx)).toEqual({ error: "same-org" });
    db.partnerOrg.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(where.id === "a" ? { id: "a", name: "A" } : null),
    );
    expect(await mergePartnerOrgs({ orgId: "a", survivorOrgId: "b" }, ctx)).toEqual({
      error: "not-found",
      missingOrgId: "b",
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it("repoints, dedupes against the survivor, deletes the source and emits one merged event", async () => {
    db.partnerOrg.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve({ id: where.id, name: "Dup" }),
    );
    db.partnerMembership.findMany
      .mockResolvedValueOnce([{ id: "m1", contactId: "c1" }, { id: "m2", contactId: "c2" }])
      .mockResolvedValueOnce([{ contactId: "c2" }]);
    db.projectPartner.findMany
      .mockResolvedValueOnce([{ id: "pp1", projectId: "p1" }, { id: "pp2", projectId: "p2" }])
      .mockResolvedValueOnce([{ projectId: "p2" }]);
    expect(await mergePartnerOrgs({ orgId: "a", survivorOrgId: "b" }, ctx)).toEqual({ ok: true, survivorOrgId: "b" });
    expect(tx.partnerMembership.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["m1"] } }, data: { orgId: "b" } });
    expect(tx.projectPartner.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["pp2"] } } });
    expect(tx.partnerOrg.delete).toHaveBeenCalledWith({ where: { id: "a" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "partner.org.merged",
      entityId: "b",
      actor,
      data: {
        mergedOrgId: "a",
        membershipIdsMoved: ["m1"],
        projectLinkIdsMoved: ["pp1"],
        projectLinkIdsRemoved: ["pp2"],
      },
      request,
    });
  });
});

describe("deletePartnerOrg", () => {
  function counts(m: number, p: number, a: number, i: number, isIndividual = false) {
    db.partnerOrg.findUnique.mockResolvedValue({ id: "o1", name: "Acme", isIndividual });
    db.partnerMembership.count.mockResolvedValue(m);
    db.projectPartner.count.mockResolvedValue(p);
    db.partnerApplication.count.mockResolvedValue(a);
    db.partnerInvite.count.mockResolvedValue(i);
  }

  it("refuses a missing or non-empty org without emitting", async () => {
    db.partnerOrg.findUnique.mockResolvedValue(null);
    expect(await deletePartnerOrg("o1", ctx)).toEqual({ error: "not-found" });
    counts(0, 1, 0, 0);
    expect(await deletePartnerOrg("o1", ctx)).toEqual({ error: "not-empty" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("deletes an empty org and emits partner.org.deleted with the name in the audit", async () => {
    counts(0, 0, 0, 0);
    db.partnerMembership.findMany.mockResolvedValue([]);
    expect(await deletePartnerOrg("o1", ctx)).toEqual({ ok: true });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "partner.org.deleted",
      entityId: "o1",
      actor,
      data: {},
      request,
      auditMetadata: { name: "Acme" },
    });
  });

  it("lets an individual's own membership go with the org and emits its removal", async () => {
    counts(1, 0, 0, 0, true);
    db.partnerMembership.findMany.mockResolvedValue([{ id: "m1" }]);
    expect(await deletePartnerOrg("o1", ctx)).toEqual({ ok: true });
    expect(db.partnerMembership.findMany).toHaveBeenCalledWith({ where: { orgId: "o1", endedAt: null }, select: { id: true } });
    expect(emit).toHaveBeenCalledWith(tx, {
      type: "partner.member.removed",
      entityId: "m1",
      actor,
      data: { orgId: "o1" },
      request,
      auditMetadata: { cascadedFromOrgDelete: true },
    });
    expect(vi.mocked(emit).mock.calls.map(([, a]) => a.type)).toEqual(["partner.member.removed", "partner.org.deleted"]);
  });
});

describe("movePartnerMember", () => {
  it("refuses the same org, a missing member and a missing target", async () => {
    expect(await movePartnerMember({ orgId: "a", membershipId: "m", targetOrgId: "a" }, ctx)).toEqual({ error: "same-org" });
    db.partnerMembership.findFirst.mockResolvedValue(null);
    db.partnerOrg.findUnique.mockResolvedValue({ id: "b" });
    expect(await movePartnerMember({ orgId: "a", membershipId: "m", targetOrgId: "b" }, ctx)).toEqual({
      error: "member-not-found",
    });
    db.partnerMembership.findFirst.mockResolvedValue({ id: "m", contactId: "c" });
    db.partnerOrg.findUnique.mockResolvedValue(null);
    expect(await movePartnerMember({ orgId: "a", membershipId: "m", targetOrgId: "b" }, ctx)).toEqual({
      error: "target-not-found",
    });
    expect(emit).not.toHaveBeenCalled();
  });
});
