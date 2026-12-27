import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { page: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn() }, $transaction: vi.fn() },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/page-sharing.server", () => ({
  addPageShare: vi.fn(),
  listPageShares: vi.fn(),
  removePageShare: vi.fn(),
  SharePrincipalError: class extends Error {},
}));
vi.mock("~/members/lib/personal-notes.server", () => ({
  NoteForbiddenError: class extends Error {},
  NoteNotFoundError: class extends Error {},
  requireNoteOwner: vi.fn(),
}));
vi.mock("~/drive/lib/page-names.server", () => ({ uniqueTitle: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { createNote, updateNote } from "../personal-notes-actions.server";

const m = prisma as any;

beforeEach(() => {
  vi.resetAllMocks();
  m.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m));
  m.page.findFirst.mockResolvedValue(null);
  m.page.create.mockResolvedValue({ id: "n1" });
  m.page.findUniqueOrThrow.mockResolvedValue({ kind: "FreeForm", title: "Old", parentPageId: "f1" });
  vi.mocked(uniqueTitle).mockImplementation(async ({ title }) => title);
});

describe("createNote names", () => {
  it("checks the name among the owner's items in the same place", async () => {
    await createNote("u1", { title: " Ideas ", kind: "Whiteboard" });
    expect(uniqueTitle).toHaveBeenCalledWith({
      workspaceType: "Member",
      workspaceId: "u1",
      parentPageId: null,
      kind: "Whiteboard",
      title: "Ideas",
    });
  });

  it("stores the numbered title when the name is taken", async () => {
    vi.mocked(uniqueTitle).mockResolvedValue("Ideas 2");
    await createNote("u1", { title: "Ideas" });
    expect(m.page.create.mock.calls[0][0].data.title).toBe("Ideas 2");
  });
});

describe("updateNote names", () => {
  it("checks a rename against the folder the note is in, excluding itself", async () => {
    await updateNote("n1", "u1", { title: "New" });
    expect(uniqueTitle).toHaveBeenCalledWith({
      workspaceType: "Member",
      workspaceId: "u1",
      parentPageId: "f1",
      kind: "FreeForm",
      title: "New",
      excludeId: "n1",
    });
  });

  it("writes the numbered title when the name is taken", async () => {
    vi.mocked(uniqueTitle).mockResolvedValue("New 2");
    await updateNote("n1", "u1", { title: "New" });
    expect(m.page.update.mock.calls[0][0].data.title).toBe("New 2");
  });

  it("does not check an icon change", async () => {
    await updateNote("n1", "u1", { iconEmoji: "x" });
    expect(uniqueTitle).not.toHaveBeenCalled();
  });
});
