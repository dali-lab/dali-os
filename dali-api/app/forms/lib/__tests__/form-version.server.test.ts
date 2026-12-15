import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { createFormVersion, deleteFormVersion, updateFormVersion } from "~/forms/lib/form-version.server";

const db = prisma as unknown as {
  formVersion: Record<string, ReturnType<typeof vi.fn>>;
  $transaction: ReturnType<typeof vi.fn>;
};
const actor = { kind: "member", userId: "u1" };
const request = new Request("http://localhost/");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.formVersion.create.mockResolvedValue({ id: "v9", versionNumber: 4 });
  db.formVersion.update.mockResolvedValue({ versionNumber: 4 });
  db.formVersion.delete.mockResolvedValue({ versionNumber: 4 });
});

describe("createFormVersion", () => {
  const data = { formId: "f1", versionNumber: 4, questions: [], createdById: "u1" };

  it("creates the version and emits form.version_created on the form", async () => {
    expect(await createFormVersion({ actorId: "u1", data, request })).toEqual({ id: "v9" });
    expect(db.formVersion.create).toHaveBeenCalledWith({ data, select: { id: true, versionNumber: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "form.version_created",
      entityId: "f1",
      actor,
      data: { versionId: "v9", versionNumber: 4 },
      request,
    });
  });

  it("runs the follow-up writes in the same transaction and emits nothing when one throws", async () => {
    const afterCreate = vi.fn().mockRejectedValue(new Error("boom"));
    await expect(createFormVersion({ actorId: "u1", data, afterCreate })).rejects.toThrow("boom");
    expect(afterCreate).toHaveBeenCalledWith(db);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it("emits nothing when the create throws", async () => {
    db.formVersion.create.mockRejectedValue(new Error("boom"));
    await expect(createFormVersion({ actorId: "u1", data })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { formVersion: { create: vi.fn().mockResolvedValue({ id: "v1", versionNumber: 1 }) } };
    await createFormVersion({ actorId: "u1", data }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.formVersion.create).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "form.version_created" }));
  });
});

describe("updateFormVersion", () => {
  it("updates the version and emits form.version_updated", async () => {
    await updateFormVersion({ actorId: "u1", formId: "f1", versionId: "v9", data: { intro: "Hi" } });
    expect(db.formVersion.update).toHaveBeenCalledWith({
      where: { id: "v9" },
      data: { intro: "Hi" },
      select: { versionNumber: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "form.version_updated",
      entityId: "f1",
      actor,
      data: { versionId: "v9", versionNumber: 4 },
      request: undefined,
    });
  });

  it("emits nothing when the update throws", async () => {
    db.formVersion.update.mockRejectedValue(new Error("boom"));
    await expect(updateFormVersion({ actorId: "u1", formId: "f1", versionId: "v9", data: {} })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteFormVersion", () => {
  it("deletes the version and emits form.version_deleted", async () => {
    await deleteFormVersion({ actorId: "u1", formId: "f1", versionId: "v9", request });
    expect(db.formVersion.delete).toHaveBeenCalledWith({ where: { id: "v9" }, select: { versionNumber: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "form.version_deleted",
      entityId: "f1",
      actor,
      data: { versionId: "v9", versionNumber: 4 },
      request,
    });
  });

  it("emits nothing when the delete throws", async () => {
    db.formVersion.delete.mockRejectedValue(new Error("boom"));
    await expect(deleteFormVersion({ actorId: "u1", formId: "f1", versionId: "v9" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
