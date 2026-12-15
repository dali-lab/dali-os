import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  project: { findUnique: vi.fn() },
  projectPartner: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit } from "~/lib/events/emit.server";
import { linkProjectPartner, unlinkProjectPartner, updateProjectPartnerDates } from "~/partners/lib/partner-access";

const request = new Request("https://x.test");
const ctx = { actorUserId: "core-1", request };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.project.findUnique.mockResolvedValue({ status: "Active" });
  db.projectPartner.create.mockResolvedValue({ id: "pp1" });
  db.projectPartner.update.mockResolvedValue({});
  db.projectPartner.delete.mockResolvedValue({});
  db.projectPartner.findUnique.mockResolvedValue({ id: "pp1", projectId: "p1", partnerOrgId: "o1" });
});

describe("linkProjectPartner", () => {
  it("creates the link and emits partner.project.linked in the transaction", async () => {
    expect(await linkProjectPartner({ projectId: "p1", partnerOrgId: "o1" }, ctx)).toEqual({ id: "pp1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.project.linked",
      entityId: "pp1",
      actor: { kind: "member", userId: "core-1" },
      data: { projectId: "p1", partnerOrgId: "o1" },
      request,
    });
  });

  it("emits nothing for an archived or missing project", async () => {
    db.project.findUnique.mockResolvedValue({ status: "Archived" });
    expect(await linkProjectPartner({ projectId: "p1", partnerOrgId: "o1" }, ctx)).toHaveProperty("error");
    db.project.findUnique.mockResolvedValue(null);
    expect(await linkProjectPartner({ projectId: "p1", partnerOrgId: "o1" }, ctx)).toHaveProperty("error");
    expect(emit).not.toHaveBeenCalled();
  });

  it("reports a duplicate link without emitting", async () => {
    db.projectPartner.create.mockRejectedValue({ code: "P2002" });
    expect(await linkProjectPartner({ projectId: "p1", partnerOrgId: "o1" }, ctx)).toEqual({
      error: "This organization is already linked to that project",
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { projectPartner: { create: vi.fn().mockResolvedValue({ id: "pp2" }) } };
    await linkProjectPartner({ projectId: "p1", partnerOrgId: "o1" }, ctx, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls[0][0]).toBe(tx);
  });
});

describe("updateProjectPartnerDates", () => {
  it("emits partner.project.updated with the new dates", async () => {
    const endedAt = new Date("2026-12-01T00:00:00Z");
    await updateProjectPartnerDates({ projectPartnerId: "pp1", endedAt }, ctx);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.project.updated",
      entityId: "pp1",
      actor: { kind: "member", userId: "core-1" },
      data: { projectId: "p1", partnerOrgId: "o1", startedAt: null, endedAt: endedAt.toISOString() },
      request,
    });
  });

  it("emits nothing when the partnership is missing or the update throws", async () => {
    db.projectPartner.findUnique.mockResolvedValue(null);
    expect(await updateProjectPartnerDates({ projectPartnerId: "x" }, ctx)).toEqual({ error: "Partnership not found" });
    db.projectPartner.findUnique.mockResolvedValue({ id: "pp1", projectId: "p1", partnerOrgId: "o1" });
    db.projectPartner.update.mockRejectedValue(new Error("boom"));
    await expect(updateProjectPartnerDates({ projectPartnerId: "pp1" }, ctx)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("unlinkProjectPartner", () => {
  it("emits partner.project.unlinked", async () => {
    expect(await unlinkProjectPartner("pp1", ctx)).toEqual({ id: "pp1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.project.unlinked",
      entityId: "pp1",
      actor: { kind: "member", userId: "core-1" },
      data: { projectId: "p1", partnerOrgId: "o1" },
      request,
    });
  });

  it("emits nothing when the partnership is missing", async () => {
    db.projectPartner.findUnique.mockResolvedValue(null);
    await unlinkProjectPartner("x", ctx);
    expect(emit).not.toHaveBeenCalled();
  });
});
