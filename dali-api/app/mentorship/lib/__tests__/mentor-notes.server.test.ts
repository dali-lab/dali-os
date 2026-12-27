import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../pair-notebook.server", () => ({
  ensureMentorNotePage: vi.fn().mockResolvedValue({ pageId: "pg" }),
  archiveMentorNotePage: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { archiveMentorNotePage, ensureMentorNotePage } from "../pair-notebook.server";
import { deleteMentorNote, openMentorNote, setMentorNoteVibe } from "../mentor-notes.server";

const db = prisma as any;
const request = new Request("http://x");
const weekOf = new Date("2026-10-12T00:00:00Z");
const input = { actorId: "mentor", menteeId: "mentee", projectId: "p1", termId: "t1", domainId: "d1", weekOf, request };
const actor = { kind: "member", userId: "mentor" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
});

describe("openMentorNote", () => {
  it("returns an existing note without writing, emitting or creating a page", async () => {
    db.mentorNote.findUnique.mockResolvedValue({ id: "n1" });
    expect(await openMentorNote(input)).toEqual({ id: "n1", created: false });
    expect(db.mentorNote.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(ensureMentorNotePage).not.toHaveBeenCalled();
  });

  it("creates the note for the caller as mentor, emits ids only, then makes its page seeded from the default template", async () => {
    const created = { id: "n1", mentorId: "mentor", pageId: null };
    db.mentorNote.findUnique.mockResolvedValue(null);
    db.mentorNoteTemplate.findFirst.mockResolvedValue({ contentJson: { a: 1 } });
    db.mentorNote.create.mockResolvedValue(created);
    expect(await openMentorNote(input)).toEqual({ id: "n1", created: true });
    expect(db.mentorNote.create.mock.calls[0][0].data).toEqual({
      mentorId: "mentor", menteeId: "mentee", projectId: "p1", termId: "t1", domainId: "d1", weekOf,
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "mentorship.note.created",
      entityId: "n1",
      actor,
      data: { mentorId: "mentor", menteeId: "mentee", projectId: "p1", termId: "t1", domainId: "d1", weekOf: weekOf.toISOString() },
      request,
    });
    expect(ensureMentorNotePage).toHaveBeenCalledWith(created, "mentor", { seed: { a: 1 } });
  });

  it("emits nothing and makes no page when the insert throws", async () => {
    db.mentorNote.findUnique.mockResolvedValue(null);
    db.mentorNoteTemplate.findFirst.mockResolvedValue(null);
    db.mentorNote.create.mockRejectedValueOnce(new Error("db"));
    await expect(openMentorNote(input)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    expect(ensureMentorNotePage).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening a transaction", async () => {
    db.mentorNote.findUnique.mockResolvedValue(null);
    db.mentorNoteTemplate.findFirst.mockResolvedValue(null);
    const tx = { mentorNote: { create: vi.fn().mockResolvedValue({ id: "t" }) } };
    await openMentorNote(input, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "t" }));
  });
});

describe("setMentorNoteVibe", () => {
  it("updates the vibe and emits note.updated without the vibe value", async () => {
    db.mentorNote.findUnique.mockResolvedValue({ vibe: null });
    await setMentorNoteVibe({ id: "n1", vibe: "Good", actorId: "mentor", request });
    expect(db.mentorNote.update).toHaveBeenCalledWith({ where: { id: "n1" }, data: { vibe: "Good" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "mentorship.note.updated", entityId: "n1", actor, data: { fields: ["vibe"] }, request,
    });
  });

  it("emits nothing when the vibe is unchanged or the write throws", async () => {
    db.mentorNote.findUnique.mockResolvedValue({ vibe: "Good" });
    await setMentorNoteVibe({ id: "n1", vibe: "Good", actorId: "mentor" });
    db.mentorNote.findUnique.mockResolvedValue({ vibe: null });
    db.mentorNote.update.mockRejectedValueOnce(new Error("db"));
    await expect(setMentorNoteVibe({ id: "n1", vibe: "Ok", actorId: "mentor" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteMentorNote", () => {
  const row = { id: "n1", mentorId: "mentor", menteeId: "mentee", projectId: "p1", termId: "t1", pageId: "pg" };

  it("deletes the note, emits note.deleted, and trashes its page only after commit", async () => {
    db.mentorNote.findUnique.mockResolvedValue(row);
    let committed = false;
    db.$transaction = vi.fn(async (fn: (tx: unknown) => unknown) => {
      const out = await fn(db);
      expect(archiveMentorNotePage).not.toHaveBeenCalled();
      committed = true;
      return out;
    });
    expect(await deleteMentorNote({ id: "n1", actorId: "core", request })).toBe(true);
    expect(committed).toBe(true);
    expect(db.mentorNote.delete).toHaveBeenCalledWith({ where: { id: "n1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "mentorship.note.deleted",
      entityId: "n1",
      actor: { kind: "member", userId: "core" },
      data: { mentorId: "mentor", menteeId: "mentee", projectId: "p1", termId: "t1" },
      request,
    });
    expect(archiveMentorNotePage).toHaveBeenCalledWith("pg");
  });

  it("returns false for a missing note", async () => {
    db.mentorNote.findUnique.mockResolvedValue(null);
    expect(await deleteMentorNote({ id: "x", actorId: "mentor" })).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing and keeps the page when the delete throws", async () => {
    db.mentorNote.findUnique.mockResolvedValue(row);
    db.mentorNote.delete.mockRejectedValueOnce(new Error("db"));
    await expect(deleteMentorNote({ id: "n1", actorId: "mentor" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    expect(archiveMentorNotePage).not.toHaveBeenCalled();
  });
});
