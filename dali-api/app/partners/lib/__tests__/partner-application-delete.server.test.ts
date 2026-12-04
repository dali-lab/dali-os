import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { partnerApplication: { findUnique: vi.fn(), delete: vi.fn() }, $transaction: vi.fn() },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { deletePartnerApplication } from "../partner-application-delete.server";

const db = prisma as unknown as {
  partnerApplication: { findUnique: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
});

describe("deletePartnerApplication", () => {
  it("deletes an application that never became a project and audits who did it", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      id: "a1",
      title: "Oops duplicate",
      stage: "New",
      resultingProjectId: null,
    });
    const request = new Request("http://localhost/core/partners/applications/a1", { method: "POST" });
    const out = await deletePartnerApplication("a1", "core-1", request);
    expect(out).toEqual({ ok: true, id: "a1", title: "Oops duplicate" });
    expect(db.partnerApplication.delete).toHaveBeenCalledWith({ where: { id: "a1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.application.deleted",
      entityId: "a1",
      actor: { kind: "member", userId: "core-1" },
      data: { stage: "New" },
      request,
      auditMetadata: { title: "Oops duplicate" },
    });
  });

  it.each(["Backlog", "Interview", "Deciding", "Accepted", "Rejected"])(
    "deletes an unpromoted application in %s",
    async (stage) => {
      db.partnerApplication.findUnique.mockResolvedValue({ id: "a1", title: "T", stage, resultingProjectId: null });
      expect((await deletePartnerApplication("a1", "core-1")).ok).toBe(true);
      expect(db.partnerApplication.delete).toHaveBeenCalledTimes(1);
    },
  );

  it("refuses an application that became a project", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      id: "a1",
      title: "Shipped",
      stage: "Accepted",
      resultingProjectId: "p1",
    });
    expect(await deletePartnerApplication("a1", "core-1")).toEqual({
      ok: false,
      reason: "promoted",
      message: "This application became a project, so it can't be deleted.",
    });
    expect(db.partnerApplication.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("deletes inside a passed transaction and emits nothing when the delete throws", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ id: "a1", title: "T", stage: "New", resultingProjectId: null });
    const tx = {
      partnerApplication: {
        findUnique: vi.fn().mockResolvedValue({ title: "T", stage: "New" }),
        delete: vi.fn().mockRejectedValue(new Error("boom")),
      },
    };
    await expect(deletePartnerApplication("a1", "core-1", undefined, tx as never)).rejects.toThrow("boom");
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("reports a missing application without deleting anything", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(null);
    expect(await deletePartnerApplication("gone", "core-1")).toMatchObject({ ok: false, reason: "not-found" });
    expect(db.partnerApplication.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
