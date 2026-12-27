import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { archiveDocTag, createDocTag, setDocTag, slugifyTag } from "../doc-tags.server";

const db = prisma as any;
const SELECT = { id: true, label: true, slug: true, color: true };
const actor = { kind: "member", userId: "ada" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.docTag = { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn(), update: vi.fn() };
  db.pageTag = { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn(), deleteMany: vi.fn() };
  db.projectFileTag = { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn(), deleteMany: vi.fn() };
});

describe("slugifyTag", () => {
  it("lowercases and hyphenates", () => {
    expect(slugifyTag("  UI/UX  ")).toBe("ui-ux");
  });

  it("falls back to 'tag' for a symbol-only label", () => {
    expect(slugifyTag("!!!")).toBe("tag");
  });
});

describe("createDocTag", () => {
  it("creates a tag and emits doc_tag.created with revived false", async () => {
    db.docTag.create.mockResolvedValue({ id: "t1", label: "UI/UX", slug: "ui-ux", color: "teal" });
    const request = new Request("http://localhost/api/doctags");
    const res = await createDocTag({ label: "UI/UX", color: "teal", actorId: "ada", request });
    expect(res).toEqual({ ok: true, tag: { id: "t1", label: "UI/UX", slug: "ui-ux", color: "teal" }, revived: false });
    expect(db.docTag.create).toHaveBeenCalledWith({
      data: { label: "UI/UX", slug: "ui-ux", color: "teal" },
      select: SELECT,
    });
    expect(emit).toHaveBeenCalledWith(db, {
      type: "doc_tag.created",
      entityId: "t1",
      actor,
      data: { revived: false },
      request,
      auditMetadata: { label: "UI/UX", slug: "ui-ux" },
    });
  });

  it("stores a null colour when none is given and uses the 'tag' slug for a symbol-only label", async () => {
    db.docTag.create.mockResolvedValue({ id: "t2", label: "!!!", slug: "tag", color: null });
    await createDocTag({ label: "!!!", actorId: "ada" });
    expect(db.docTag.findUnique).toHaveBeenCalledWith({ where: { slug: "tag" } });
    expect(db.docTag.create).toHaveBeenCalledWith({ data: { label: "!!!", slug: "tag", color: null }, select: SELECT });
  });

  it("adds via to the audit metadata when given", async () => {
    db.docTag.create.mockResolvedValue({ id: "t1", label: "Design", slug: "design", color: null });
    await createDocTag({ label: "Design", actorId: "ada", via: "mcp" });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ auditMetadata: { label: "Design", slug: "design", via: "mcp" } }));
  });

  it("revives an archived tag, keeping its colour, and emits revived true", async () => {
    db.docTag.findUnique.mockResolvedValue({ id: "t1", archivedAt: new Date(), color: "red" });
    db.docTag.update.mockResolvedValue({ id: "t1", label: "Design", slug: "design", color: "red" });
    const res = await createDocTag({ label: "Design", actorId: "ada" });
    expect(res).toMatchObject({ ok: true, revived: true });
    expect(db.docTag.update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { archivedAt: null, label: "Design", color: "red" },
      select: SELECT,
    });
    expect(db.docTag.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ type: "doc_tag.created", entityId: "t1", data: { revived: true } }));
  });

  it("replaces the colour of a revived tag when a new one is given", async () => {
    db.docTag.findUnique.mockResolvedValue({ id: "t1", archivedAt: new Date(), color: "red" });
    db.docTag.update.mockResolvedValue({ id: "t1", label: "Design", slug: "design", color: "blue" });
    await createDocTag({ label: "Design", color: "blue", actorId: "ada" });
    expect(db.docTag.update).toHaveBeenCalledWith(expect.objectContaining({ data: { archivedAt: null, label: "Design", color: "blue" } }));
  });

  it("returns exists with no write and no emit when an active tag has the slug", async () => {
    db.docTag.findUnique.mockResolvedValue({ id: "t1", archivedAt: null });
    expect(await createDocTag({ label: "Design", actorId: "ada" })).toEqual({ ok: false, reason: "exists" });
    expect(db.docTag.create).not.toHaveBeenCalled();
    expect(db.docTag.update).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("does not emit when the write throws", async () => {
    db.docTag.create.mockRejectedValue(new Error("boom"));
    await expect(createDocTag({ label: "Design", actorId: "ada" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { docTag: { create: vi.fn().mockResolvedValue({ id: "t9", label: "A", slug: "a", color: null }), update: vi.fn() } };
    await createDocTag({ label: "A", actorId: "ada" }, tx as never);
    expect(tx.docTag.create).toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "t9" }));
  });
});

describe("archiveDocTag", () => {
  it("archives and emits doc_tag.archived", async () => {
    const request = new Request("http://localhost/x");
    await archiveDocTag({ tagId: "t1", actorId: "ada", request });
    expect(db.docTag.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { archivedAt: expect.any(Date) } });
    expect(emit).toHaveBeenCalledWith(db, { type: "doc_tag.archived", entityId: "t1", actor, data: {}, request });
  });

  it("does not emit when the write throws", async () => {
    db.docTag.update.mockRejectedValue(new Error("boom"));
    await expect(archiveDocTag({ tagId: "t1", actorId: "ada" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("setDocTag", () => {
  const base = { tagId: "t1", actorId: "ada" } as const;
  const ADDED = { count: 1 };
  const NOOP = { count: 0 };

  beforeEach(() => {
    db.pageTag.createMany = vi.fn().mockResolvedValue(ADDED);
    db.projectFileTag.createMany = vi.fn().mockResolvedValue(ADDED);
    db.pageTag.deleteMany.mockResolvedValue(ADDED);
    db.projectFileTag.deleteMany.mockResolvedValue(ADDED);
  });

  it("adds a tag to a doc and emits document.tagged", async () => {
    const request = new Request("http://localhost/x");
    expect(await setDocTag({ ...base, targetType: "doc", targetId: "p1", op: "add", request })).toBe(true);
    expect(db.pageTag.createMany).toHaveBeenCalledWith({ data: [{ pageId: "p1", tagId: "t1" }], skipDuplicates: true });
    expect(emit).toHaveBeenCalledWith(db, { type: "document.tagged", entityId: "p1", actor, data: { tagId: "t1" }, request });
  });

  it("removes a tag from a doc and emits document.untagged", async () => {
    expect(await setDocTag({ ...base, targetType: "doc", targetId: "p1", op: "remove" })).toBe(true);
    expect(db.pageTag.deleteMany).toHaveBeenCalledWith({ where: { pageId: "p1", tagId: "t1" } });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ type: "document.untagged", entityId: "p1", actor, data: { tagId: "t1" } }));
  });

  it("adds a tag to a file and emits file.tagged", async () => {
    expect(await setDocTag({ ...base, targetType: "file", targetId: "f1", op: "add" })).toBe(true);
    expect(db.projectFileTag.createMany).toHaveBeenCalledWith({ data: [{ fileId: "f1", tagId: "t1" }], skipDuplicates: true });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ type: "file.tagged", entityId: "f1", actor, data: { tagId: "t1" } }));
  });

  it("removes a tag from a file and emits file.untagged", async () => {
    expect(await setDocTag({ ...base, targetType: "file", targetId: "f1", op: "remove" })).toBe(true);
    expect(db.projectFileTag.deleteMany).toHaveBeenCalledWith({ where: { fileId: "f1", tagId: "t1" } });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ type: "file.untagged", entityId: "f1", data: { tagId: "t1" } }));
  });

  it.each(["doc", "file"] as const)("returns false without emitting when the tag was already applied on a %s", async (targetType) => {
    db.pageTag.createMany.mockResolvedValue(NOOP);
    db.projectFileTag.createMany.mockResolvedValue(NOOP);
    expect(await setDocTag({ ...base, targetType, targetId: "x1", op: "add" })).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it.each(["doc", "file"] as const)("returns false without emitting when removing an absent tag on a %s", async (targetType) => {
    db.pageTag.deleteMany.mockResolvedValue(NOOP);
    db.projectFileTag.deleteMany.mockResolvedValue(NOOP);
    expect(await setDocTag({ ...base, targetType, targetId: "x1", op: "remove" })).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it("does not emit when the write throws", async () => {
    db.pageTag.createMany.mockRejectedValue(new Error("boom"));
    await expect(setDocTag({ ...base, targetType: "doc", targetId: "p1", op: "add" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { projectFileTag: { createMany: vi.fn().mockResolvedValue(ADDED), deleteMany: vi.fn() } };
    expect(await setDocTag({ ...base, targetType: "file", targetId: "f1", op: "add" }, tx as never)).toBe(true);
    expect(tx.projectFileTag.createMany).toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "file.tagged" }));
  });
});
