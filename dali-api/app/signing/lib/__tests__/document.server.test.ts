import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const prisma = {
    signingDocument: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    signingDocumentVersion: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  return { prisma };
});
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  configureSigningDocument,
  createSigningDocument,
  deleteDraftVersion,
  renameAgreement,
  saveSigningVersion,
  setSigningDocumentArchived,
} from "../document.server";

const db = prisma as any;
const request = new Request("http://x");
const actor = { kind: "member", userId: "u1" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(emit).mockResolvedValue(undefined);
  db.signingDocument.findUnique.mockResolvedValue(null);
  db.signingDocument.create.mockResolvedValue({ id: "d1" });
});

describe("createSigningDocument", () => {
  it("creates with a unique slug and emits signing.document.created, naming it only in the audit", async () => {
    db.signingDocument.findUnique.mockResolvedValueOnce({ id: "taken" }).mockResolvedValue(null);
    const out = await createSigningDocument({
      name: "Lab NDA",
      gateScope: "None",
      audience: "Manual",
      cadence: "Once",
      kind: null,
      folderPageId: "f1",
      actorId: "u1",
      request,
    });
    expect(out).toEqual({ id: "d1" });
    expect(db.signingDocument.create.mock.calls[0][0].data).toMatchObject({ name: "Lab NDA", slug: "lab-nda-2", kind: null, folderPageId: "f1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "signing.document.created",
      entityId: "d1",
      actor,
      data: { gateScope: "None", audience: "Manual", cadence: "Once" },
      auditMetadata: { name: "Lab NDA" },
      request,
    });
  });

  it("leaves kind and audienceGroupId out when not given", async () => {
    await createSigningDocument({ name: "A", gateScope: "None", audience: "Manual", cadence: "Once", folderPageId: null, actorId: "u1" });
    const data = db.signingDocument.create.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("kind");
    expect(data).not.toHaveProperty("audienceGroupId");
  });

  it("emits nothing when the create throws", async () => {
    db.signingDocument.create.mockRejectedValue(new Error("boom"));
    await expect(
      createSigningDocument({ name: "A", gateScope: "None", audience: "Manual", cadence: "Once", folderPageId: null, actorId: "u1" }),
    ).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("renameAgreement", () => {
  it("renames and emits signing.document.renamed with the old and new name in the audit", async () => {
    db.signingDocument.findUnique.mockResolvedValue({ name: "Old" });
    expect(await renameAgreement({ documentId: "d1", name: " New ", userId: "u1", request })).toEqual({ ok: true });
    expect(db.signingDocument.update).toHaveBeenCalledWith({ where: { id: "d1" }, data: { name: "New" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "signing.document.renamed",
      entityId: "d1",
      actor,
      data: {},
      auditMetadata: { name: "New", before: "Old" },
      request,
    });
  });

  it("rejects a blank name without writing", async () => {
    expect(await renameAgreement({ documentId: "d1", name: "  ", userId: "u1" })).toEqual({ error: "Name is required" });
    expect(db.signingDocument.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("configureSigningDocument", () => {
  it("writes the data and emits the changed field names, with values only in the audit", async () => {
    await configureSigningDocument({ documentId: "d1", data: { cadence: "PerTerm", audienceGroupId: null }, actorId: "u1", request });
    expect(db.signingDocument.update).toHaveBeenCalledWith({ where: { id: "d1" }, data: { cadence: "PerTerm", audienceGroupId: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "signing.document.configured",
      entityId: "d1",
      actor,
      data: { fields: ["cadence", "audienceGroupId"] },
      auditMetadata: { cadence: "PerTerm", audienceGroupId: null },
      request,
    });
  });
});

describe("setSigningDocumentArchived", () => {
  it("archives and emits signing.document.archived", async () => {
    await setSigningDocumentArchived({ documentId: "d1", archived: true, actorId: "u1" });
    expect(db.signingDocument.update.mock.calls[0][0].data.archivedAt).toBeInstanceOf(Date);
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ type: "signing.document.archived", entityId: "d1" });
  });

  it("unarchives and emits signing.document.unarchived", async () => {
    await setSigningDocumentArchived({ documentId: "d1", archived: false, actorId: "u1" });
    expect(db.signingDocument.update).toHaveBeenCalledWith({ where: { id: "d1" }, data: { archivedAt: null } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ type: "signing.document.unarchived" });
  });
});

describe("saveSigningVersion", () => {
  const base = { documentId: "d1", body: [{ a: 1 }], roles: ["member"], actorId: "u1", request };

  it("updates an editable draft in place and emits signing.version.updated", async () => {
    db.signingDocumentVersion.findFirst.mockResolvedValue({ id: "v1", versionNumber: 2, publishedAt: null, _count: { signatures: 0 } });
    expect(await saveSigningVersion(base)).toEqual({ versionId: "v1", updated: true });
    expect(db.signingDocumentVersion.update).toHaveBeenCalledWith({
      where: { id: "v1" },
      data: { body: [{ a: 1 }], roles: ["member"], createdById: "u1" },
    });
    expect(db.signingDocumentVersion.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "signing.version.updated",
      entityId: "v1",
      actor,
      data: { documentId: "d1" },
      request,
    });
  });

  it("appends a new version when the newest is published or signed", async () => {
    db.signingDocumentVersion.findFirst.mockResolvedValue({ id: "v1", versionNumber: 2, publishedAt: new Date(), _count: { signatures: 0 } });
    db.signingDocumentVersion.create.mockResolvedValue({ id: "v3" });
    expect(await saveSigningVersion(base)).toEqual({ versionId: "v3", updated: false });
    expect(db.signingDocumentVersion.create.mock.calls[0][0].data).toMatchObject({ documentId: "d1", versionNumber: 3 });
    expect(db.signingDocumentVersion.create.mock.calls[0][0].data).not.toHaveProperty("publishedAt");
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "signing.version.created",
      entityId: "v3",
      data: { documentId: "d1", versionNumber: 3, published: false },
    });
  });

  it("publishNow always creates a published version, even over an editable draft", async () => {
    db.signingDocumentVersion.findFirst.mockResolvedValue({ id: "v1", versionNumber: 1, publishedAt: null, _count: { signatures: 0 } });
    db.signingDocumentVersion.create.mockResolvedValue({ id: "v2" });
    await saveSigningVersion({ ...base, publishNow: true });
    expect(db.signingDocumentVersion.update).not.toHaveBeenCalled();
    expect(db.signingDocumentVersion.create.mock.calls[0][0].data.publishedAt).toBeInstanceOf(Date);
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { versionNumber: 2, published: true } });
  });

  it("starts at version 1 when there are none", async () => {
    db.signingDocumentVersion.findFirst.mockResolvedValue(null);
    db.signingDocumentVersion.create.mockResolvedValue({ id: "v1" });
    await saveSigningVersion(base);
    expect(db.signingDocumentVersion.create.mock.calls[0][0].data.versionNumber).toBe(1);
  });

  it("emits nothing when the write throws", async () => {
    db.signingDocumentVersion.findFirst.mockResolvedValue(null);
    db.signingDocumentVersion.create.mockRejectedValue(new Error("boom"));
    await expect(saveSigningVersion(base)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteDraftVersion", () => {
  const args = { documentId: "d1", versionId: "v1", actorId: "u1", request };
  const draft = { documentId: "d1", publishedAt: null, _count: { signatures: 0, bindings: 0 } };

  it("deletes a draft and emits signing.version.deleted", async () => {
    db.signingDocumentVersion.findUnique.mockResolvedValue(draft);
    expect(await deleteDraftVersion(args)).toEqual({ ok: true });
    expect(db.signingDocumentVersion.delete).toHaveBeenCalledWith({ where: { id: "v1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "signing.version.deleted",
      entityId: "v1",
      actor,
      data: { documentId: "d1" },
      request,
    });
  });

  it.each([
    ["missing", null],
    ["another document's", { ...draft, documentId: "other" }],
  ])("reports not-found for a %s version", async (_label, row) => {
    db.signingDocumentVersion.findUnique.mockResolvedValue(row);
    expect(await deleteDraftVersion(args)).toEqual({ error: "not-found" });
    expect(db.signingDocumentVersion.delete).not.toHaveBeenCalled();
  });

  it.each([
    ["published", { ...draft, publishedAt: new Date() }],
    ["signed", { ...draft, _count: { signatures: 1, bindings: 0 } }],
    ["in force", { ...draft, _count: { signatures: 0, bindings: 1 } }],
  ])("refuses a %s version", async (_label, row) => {
    db.signingDocumentVersion.findUnique.mockResolvedValue(row);
    expect(await deleteDraftVersion(args)).toEqual({ error: "in-use" });
    expect(db.signingDocumentVersion.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
