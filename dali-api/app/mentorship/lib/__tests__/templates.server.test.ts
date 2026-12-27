import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { createMentorNoteTemplate, deleteMentorNoteTemplate, updateMentorNoteTemplate } from "../templates.server";

const db = prisma as any;
const request = new Request("http://x");
const actor = { kind: "member", userId: "ada" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
});

describe("createMentorNoteTemplate", () => {
  it("creates and emits template.created", async () => {
    db.mentorNoteTemplate.create.mockResolvedValue({ id: "t1" });
    expect(await createMentorNoteTemplate({ name: "Weekly", isDefault: false, actorId: "ada", request })).toEqual({ id: "t1" });
    expect(db.mentorNoteTemplate.create).toHaveBeenCalledWith({
      data: { name: "Weekly", contentJson: {}, isDefault: false, lastUpdatedBy: "ada" },
      select: { id: true },
    });
    expect(db.mentorNoteTemplate.updateMany).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "mentorship.template.created", entityId: "t1", actor, data: { isDefault: false }, request,
    });
  });

  it("clears the other defaults first when the new one is the default", async () => {
    db.mentorNoteTemplate.create.mockResolvedValue({ id: "t1" });
    await createMentorNoteTemplate({ name: "W", isDefault: true, actorId: "ada" });
    expect(db.mentorNoteTemplate.updateMany).toHaveBeenCalledWith({ where: { isDefault: true }, data: { isDefault: false } });
  });

  it("emits nothing when the insert throws, and uses a passed tx", async () => {
    db.mentorNoteTemplate.create.mockRejectedValueOnce(new Error("db"));
    await expect(createMentorNoteTemplate({ name: "W", isDefault: false, actorId: "ada" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    const tx = { mentorNoteTemplate: { create: vi.fn().mockResolvedValue({ id: "t" }) } };
    await createMentorNoteTemplate({ name: "W", isDefault: false, actorId: "ada" }, tx as never);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "t" }));
  });
});

describe("updateMentorNoteTemplate", () => {
  it("updates and emits only the changed field names", async () => {
    await updateMentorNoteTemplate({ id: "t1", name: "New", isDefault: true, actorId: "ada", request });
    expect(db.mentorNoteTemplate.updateMany).toHaveBeenCalledWith({
      where: { isDefault: true, NOT: { id: "t1" } }, data: { isDefault: false },
    });
    expect(db.mentorNoteTemplate.update).toHaveBeenCalledWith({
      where: { id: "t1" }, data: { lastUpdatedBy: "ada", name: "New", isDefault: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "mentorship.template.updated", entityId: "t1", actor, data: { fields: ["name", "isDefault"] }, request,
    });
  });

  it("emits nothing when the update throws", async () => {
    db.mentorNoteTemplate.update.mockRejectedValueOnce(new Error("db"));
    await expect(updateMentorNoteTemplate({ id: "t1", name: "x", actorId: "ada" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteMentorNoteTemplate", () => {
  it("deletes and emits template.deleted", async () => {
    await deleteMentorNoteTemplate({ id: "t1", actorId: "ada", request });
    expect(db.mentorNoteTemplate.delete).toHaveBeenCalledWith({ where: { id: "t1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "mentorship.template.deleted", entityId: "t1", actor, data: {}, request,
    });
  });

  it("emits nothing when the delete throws", async () => {
    db.mentorNoteTemplate.delete.mockRejectedValueOnce(new Error("db"));
    await expect(deleteMentorNoteTemplate({ id: "t1", actorId: "ada" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});
