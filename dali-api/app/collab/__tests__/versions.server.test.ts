import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn() },
    collabDocumentVersion: { findUnique: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/collab/persistence", () => ({ restoreVersion: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { emit } from "~/lib/events/emit.server";
import { restoreVersion } from "~/collab/persistence";
import { nameCollabVersion, restoreCollabVersion } from "~/collab/versions.server";

const db = prisma as unknown as {
  page: { findUnique: ReturnType<typeof vi.fn> };
  collabDocumentVersion: Record<string, ReturnType<typeof vi.fn>>;
  $transaction: ReturnType<typeof vi.fn>;
};
const server = { name: "server" } as never;
const request = new Request("http://localhost/");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.page.findUnique.mockResolvedValue({ workspaceType: "Lab" });
  db.collabDocumentVersion.findUnique.mockResolvedValue({ label: null });
});

describe("nameCollabVersion", () => {
  it("sets the label and emits document.version_named", async () => {
    await nameCollabVersion({ versionId: "v1", documentName: "doc:p1:body", label: "Before review", actor: { kind: "member", userId: "u1" }, request });
    expect(db.collabDocumentVersion.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { label: "Before review" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "document.version_named",
      entityId: "v1",
      actor: { kind: "member", userId: "u1" },
      data: { documentName: "doc:p1:body", labeled: true },
      request,
    });
  });

  it("emits labeled false when the label is cleared", async () => {
    db.collabDocumentVersion.findUnique.mockResolvedValue({ label: "Old" });
    await nameCollabVersion({ versionId: "v1", documentName: "doc:p1:body", label: null });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ data: { documentName: "doc:p1:body", labeled: false } }));
  });

  it("emits as the system when no actor is given", async () => {
    await nameCollabVersion({ versionId: "v1", documentName: "partnersow:a1:body", label: "Approved" });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ actor: { kind: "system" } }));
  });

  it("writes but emits nothing when the label did not change", async () => {
    db.collabDocumentVersion.findUnique.mockResolvedValue({ label: "Same" });
    await nameCollabVersion({ versionId: "v1", documentName: "doc:p1:body", label: "Same" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing for a personal note", async () => {
    db.page.findUnique.mockResolvedValue({ workspaceType: "Member" });
    await nameCollabVersion({ versionId: "v1", documentName: "doc:p1:body", label: "Mine" });
    expect(db.collabDocumentVersion.update).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.collabDocumentVersion.update.mockRejectedValue(new Error("boom"));
    await expect(nameCollabVersion({ versionId: "v1", documentName: "doc:p1:body", label: "x" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { collabDocumentVersion: { findUnique: vi.fn().mockResolvedValue({ label: null }), update: vi.fn() } };
    await nameCollabVersion({ versionId: "v1", documentName: "doc:p1:body", label: "x" }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "document.version_named" }));
  });
});

describe("restoreCollabVersion", () => {
  const args = { server, documentName: "doc:p1:body", versionId: "v1", actorId: "u1", request };

  it("restores, then emits document.version_restored as the member", async () => {
    await restoreCollabVersion(args);
    expect(restoreVersion).toHaveBeenCalledWith(server, "doc:p1:body", "v1", "u1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "document.version_restored",
      entityId: "v1",
      actor: { kind: "member", userId: "u1" },
      data: { documentName: "doc:p1:body" },
      request,
    });
  });

  it("emits nothing when the restore throws", async () => {
    vi.mocked(restoreVersion).mockRejectedValueOnce(new Error("boom"));
    await expect(restoreCollabVersion(args)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("does not fail a completed restore when recording the event fails, and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(emit).mockRejectedValueOnce(new Error("event insert failed"));
    await expect(restoreCollabVersion(args)).resolves.toBeUndefined();
    expect(restoreVersion).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("v1"), expect.any(Error));
    log.mockRestore();
  });

  it("restores a personal note without an event", async () => {
    db.page.findUnique.mockResolvedValue({ workspaceType: "Member" });
    await restoreCollabVersion(args);
    expect(restoreVersion).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith({
      action: "note.version.restore",
      userId: "u1",
      targetId: "p1",
      metadata: { versionId: "v1" },
      request,
    });
  });

  it("writes no audit row for a shared document restore", async () => {
    await restoreCollabVersion(args);
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("emits for rooms that are not page bodies", async () => {
    await restoreCollabVersion({ ...args, documentName: "task:t1:description" });
    expect(db.page.findUnique).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledTimes(1);
  });
});
