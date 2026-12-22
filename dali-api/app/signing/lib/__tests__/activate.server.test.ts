import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => {
  const prisma = {
    signingDocumentVersion: { findUnique: vi.fn(), update: vi.fn() },
    signingDocument: { findUniqueOrThrow: vi.fn() },
    signingBinding: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn(), delete: vi.fn() },
    $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  return { prisma };
});
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/signing/lib/scope.server", () => ({ resolveAdminScope: vi.fn() }));
vi.mock("~/signing/lib/presign.server", () => ({ applyAdminSignatures: vi.fn() }));
vi.mock("~/signing/lib/notify.server", () => ({ notifySignRequest: vi.fn(), clearSignRequests: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { resolveAdminScope } from "~/signing/lib/scope.server";
import { applyAdminSignatures } from "~/signing/lib/presign.server";
import { notifySignRequest } from "~/signing/lib/notify.server";
import { activateVersion, bindVersion, publishVersion, unbindVersion } from "~/signing/lib/activate.server";

const mockPrisma = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(emit).mockResolvedValue(undefined);
});

describe("activateVersion", () => {
  it("errors when the version doesn't belong to the document", async () => {
    mockPrisma.signingDocumentVersion.findUnique.mockResolvedValue({
      publishedAt: new Date(),
      body: [],
      documentId: "other",
    });
    const r = await activateVersion({ documentId: "doc1", versionId: "v1", userId: "u1" });
    expect(r).toEqual({ error: "Version not found." });
    expect(mockPrisma.signingBinding.upsert).not.toHaveBeenCalled();
  });

  it("errors when the version is unpublished", async () => {
    mockPrisma.signingDocumentVersion.findUnique.mockResolvedValue({
      publishedAt: null,
      body: [],
      documentId: "doc1",
    });
    const r = await activateVersion({ documentId: "doc1", versionId: "v1", userId: "u1" });
    expect(r).toHaveProperty("error");
    expect(mockPrisma.signingBinding.upsert).not.toHaveBeenCalled();
  });

  it("propagates a scope-resolution error", async () => {
    mockPrisma.signingDocumentVersion.findUnique.mockResolvedValue({
      publishedAt: new Date(),
      body: [],
      documentId: "doc1",
    });
    mockPrisma.signingDocument.findUniqueOrThrow.mockResolvedValue({ cadence: "PerTerm" });
    vi.mocked(resolveAdminScope).mockResolvedValue({ error: "No current term." });
    const r = await activateVersion({ documentId: "doc1", versionId: "v1", userId: "u1" });
    expect(r).toEqual({ error: "No current term." });
    expect(notifySignRequest).not.toHaveBeenCalled();
  });

  it("upserts the binding, records counter-sigs, emits, and notifies", async () => {
    mockPrisma.signingDocumentVersion.findUnique.mockResolvedValue({
      publishedAt: new Date(),
      body: [{ t: 1 }],
      documentId: "doc1",
    });
    mockPrisma.signingDocument.findUniqueOrThrow.mockResolvedValue({ cadence: "PerTerm" });
    vi.mocked(resolveAdminScope).mockResolvedValue({ scopeKey: "term:t1", termId: "t1" });
    mockPrisma.signingBinding.upsert.mockResolvedValue({ id: "b1" });

    const r = await activateVersion({ documentId: "doc1", versionId: "v1", userId: "u9" });

    expect(r).toEqual({ ok: true, bindingId: "b1" });
    expect(mockPrisma.signingBinding.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { documentId_scopeKey: { documentId: "doc1", scopeKey: "term:t1" } },
        create: expect.objectContaining({ versionId: "v1", termId: "t1" }),
        update: { versionId: "v1", rescindedAt: null, rescindNote: null },
      }),
    );
    expect(applyAdminSignatures).toHaveBeenCalledWith({ bindingId: "b1", versionId: "v1", body: [{ t: 1 }] }, prisma);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "signing.binding.set",
      entityId: "b1",
      actor: { kind: "member", userId: "u9" },
      data: { documentId: "doc1", versionId: "v1", scopeKey: "term:t1" },
      request: undefined,
    });
    expect(notifySignRequest).toHaveBeenCalledWith("b1", {});
  });
});

describe("activateVersion failure and system paths", () => {
  beforeEach(() => {
    mockPrisma.signingDocumentVersion.findUnique.mockResolvedValue({ publishedAt: new Date(), body: [], documentId: "doc1" });
    mockPrisma.signingDocument.findUniqueOrThrow.mockResolvedValue({ cadence: "PerTerm" });
    vi.mocked(resolveAdminScope).mockResolvedValue({ scopeKey: "term:t1", termId: "t1" });
    mockPrisma.signingBinding.upsert.mockResolvedValue({ id: "b1" });
  });

  it("notifies nobody and emits nothing when the counter-signature write throws", async () => {
    vi.mocked(applyAdminSignatures).mockRejectedValue(new Error("boom"));
    await expect(activateVersion({ documentId: "doc1", versionId: "v1", userId: "u9" })).rejects.toThrow("boom");
    expect(notifySignRequest).not.toHaveBeenCalled();
  });

  it("attributes a scheduled activation to the system", async () => {
    await activateVersion({ documentId: "doc1", versionId: "v1", userId: null });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ actor: { kind: "system" } });
  });
});

describe("bindVersion", () => {
  it("updates the existing binding in place when given its id", async () => {
    mockPrisma.signingBinding.update.mockResolvedValue({ id: "b7" });
    const out = await bindVersion({ documentId: "doc1", versionId: "v2", scopeKey: "cycle:c1", cycleId: "c1", bindingId: "b7", userId: "u1" });
    expect(mockPrisma.signingBinding.update).toHaveBeenCalledWith({
      where: { id: "b7" },
      data: { versionId: "v2", documentId: "doc1", scopeKey: "cycle:c1", rescindedAt: null, rescindNote: null },
      select: { id: true },
    });
    expect(mockPrisma.signingBinding.upsert).not.toHaveBeenCalled();
    expect(out).toEqual({ id: "b7" });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ type: "signing.binding.set", entityId: "b7" });
  });

  it("emits nothing when the write throws", async () => {
    mockPrisma.signingBinding.upsert.mockRejectedValue(new Error("boom"));
    await expect(bindVersion({ documentId: "d", versionId: "v", scopeKey: "k", userId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    mockPrisma.signingBinding.upsert.mockResolvedValue({ id: "b1" });
    const tx = { signingBinding: mockPrisma.signingBinding };
    await bindVersion({ documentId: "d", versionId: "v", scopeKey: "k", userId: "u1" }, tx as never);
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});

describe("unbindVersion", () => {
  it("deletes the binding and emits signing.binding.removed", async () => {
    await unbindVersion({ bindingId: "b1", documentId: "doc1", scopeKey: "cycle:c1", userId: "u1" });
    expect(mockPrisma.signingBinding.delete).toHaveBeenCalledWith({ where: { id: "b1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "signing.binding.removed",
      entityId: "b1",
      actor: { kind: "member", userId: "u1" },
      data: { documentId: "doc1", scopeKey: "cycle:c1" },
      request: undefined,
    });
  });
});

describe("publishVersion", () => {
  it("publishes a draft and emits signing.version.published", async () => {
    mockPrisma.signingDocumentVersion.findUnique.mockResolvedValue({ documentId: "doc1", publishedAt: null });
    expect(await publishVersion({ documentId: "doc1", versionId: "v1", userId: "u1" })).toEqual({ ok: true });
    expect(mockPrisma.signingDocumentVersion.update.mock.calls[0]![0].data.publishedAt).toBeInstanceOf(Date);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "signing.version.published",
      entityId: "v1",
      actor: { kind: "member", userId: "u1" },
      data: { documentId: "doc1" },
      request: undefined,
    });
  });

  it("does nothing for an already published version", async () => {
    mockPrisma.signingDocumentVersion.findUnique.mockResolvedValue({ documentId: "doc1", publishedAt: new Date() });
    expect(await publishVersion({ documentId: "doc1", versionId: "v1", userId: "u1" })).toEqual({ ok: true });
    expect(mockPrisma.signingDocumentVersion.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("errors for a version of another document", async () => {
    mockPrisma.signingDocumentVersion.findUnique.mockResolvedValue({ documentId: "other", publishedAt: null });
    expect(await publishVersion({ documentId: "doc1", versionId: "v1", userId: "u1" })).toEqual({ error: "Version not found." });
    expect(emit).not.toHaveBeenCalled();
  });
});
