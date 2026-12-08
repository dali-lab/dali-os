import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
import { prisma as __txDb } from "~/lib/db.server";
import { beforeEach as __txBefore } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), findMany: vi.fn(), delete: vi.fn(), updateMany: vi.fn() },
    project: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    term: { findUnique: vi.fn() },
    groupDefinition: { findUnique: vi.fn() },
    pageShare: { upsert: vi.fn() },
    collabDocument: { findUnique: vi.fn(), updateMany: vi.fn() },
    collabDocumentVersion: { updateMany: vi.fn() },
    mentorNote: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/pages.server", () => ({ ensureMeetingNotebook: vi.fn(), createNotebookTab: vi.fn() }));
vi.mock("~/drive/lib/drive-receivers.server", () => ({
  resolveFilingFolder: vi.fn(),
  ensureSubfolder: vi.fn(),
  singletonSlot: vi.fn((processType: string, folderType: string) => ({ processType, folderType })),
}));
vi.mock("~/drive/lib/page-trash.server", () => ({ trashPage: vi.fn().mockResolvedValue({ archivedDescendants: 0 }) }));
vi.mock("~/collab/write", () => ({ replaceCollabDocContent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { trashPage } from "~/drive/lib/page-trash.server";
import { createNotebookTab, ensureMeetingNotebook } from "~/lib/pages.server";
import { ensureSubfolder, resolveFilingFolder } from "~/drive/lib/drive-receivers.server";
import { replaceCollabDocContent } from "~/collab/write";
import {
  archiveMentorNotePage,
  ensureMentorNotePage,
  ensurePairNotebook,
  pairNotebookKey,
  pairNotebookTitle,
  weekTabTitle,
  type MentorNoteRef,
} from "../pair-notebook.server";

const m = prisma as any;

const PAIR = { mentorId: "u_mentor", menteeId: "u_mentee", projectId: "p1", termId: "t1", domainId: "d1" };
const NOTE: MentorNoteRef = {
  id: "n1",
  ...PAIR,
  weekOf: new Date("2026-10-12T00:00:00Z"),
  pageId: null,
};
const BLOCKS = [{ type: "paragraph", content: "hello" }];

beforeEach(() => {
  vi.resetAllMocks();
  m.page.findUnique.mockResolvedValue(null);
  m.page.findMany.mockResolvedValue([]);
  m.project.findUnique.mockResolvedValue({ name: "Ultrasound Education" });
  m.user.findUnique.mockImplementation(async ({ where }: any) =>
    where.id === PAIR.mentorId ? { firstName: "Mia", lastName: "Mentor" } : { firstName: "Eli", lastName: "Mentee" },
  );
  m.term.findUnique.mockResolvedValue({ code: "26F" });
  m.groupDefinition.findUnique.mockResolvedValue({ id: "g_core" });
  vi.mocked(resolveFilingFolder).mockResolvedValue({ folderId: "root_m", viaReceiver: false });
  vi.mocked(ensureSubfolder).mockResolvedValue("term_folder");
  vi.mocked(ensureMeetingNotebook).mockResolvedValue({ id: "nb1" });
  vi.mocked(createNotebookTab).mockResolvedValue({ id: "tab1" });
  m.pageShare.upsert.mockResolvedValue({});
  m.collabDocument.findUnique.mockResolvedValue(null);
  m.collabDocument.updateMany.mockResolvedValue({ count: 0 });
  m.collabDocumentVersion.updateMany.mockResolvedValue({ count: 0 });
  m.mentorNote.updateMany.mockResolvedValue({ count: 1 });
  m.page.delete.mockResolvedValue({});
  m.$transaction.mockImplementation(async (fn: any) => fn(prisma));
});

describe("pair notebook naming", () => {
  it("keys a notebook by the full mentor, mentee, project, term, domain tuple", () => {
    expect(pairNotebookKey(PAIR)).toBe("mentorship:u_mentor:u_mentee:p1:t1:d1");
  });

  it("titles it with the mentee, mentor and term", () => {
    expect(pairNotebookTitle("Eli Mentee", "Mia Mentor", "26F")).toBe("Eli Mentee with Mia Mentor (26F)");
  });

  it("titles a week tab by its Monday in UTC", () => {
    expect(weekTabTitle(new Date("2026-10-12T00:00:00Z"))).toBe("Week of Oct 12, 2026");
  });
});

describe("ensurePairNotebook", () => {
  it("returns a live notebook for the key without creating or re-sharing", async () => {
    m.page.findUnique.mockResolvedValue({ id: "nb_old", archivedAt: null });

    expect(await ensurePairNotebook({ ...PAIR, actorId: "u_core" })).toEqual({ id: "nb_old" });

    expect(ensureMeetingNotebook).not.toHaveBeenCalled();
    expect(m.pageShare.upsert).not.toHaveBeenCalled();
  });

  it("creates a restricted Lab notebook under the term folder, keyed and titled by the pair", async () => {
    vi.mocked(resolveFilingFolder).mockResolvedValue({ folderId: "f_recv", viaReceiver: true });

    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(resolveFilingFolder).toHaveBeenCalledWith(
      { processType: "Mentorship", folderType: "MentorNotebooks" },
      "u_core",
    );
    expect(ensureMeetingNotebook).toHaveBeenCalledWith({
      key: "mentorship:u_mentor:u_mentee:p1:t1:d1",
      title: "Eli Mentee with Mia Mentor (26F)",
      createdById: "u_core",
      workspaceType: "Lab",
      workspaceId: null,
      parentPageId: "term_folder",
      restricted: true,
    });
  });

  it("adds the project to the title when the pair has another live notebook this term for a different project", async () => {
    m.page.findMany.mockResolvedValue([{ notebookKey: "mentorship:u_mentor:u_mentee:p_other:t1:d1" }]);

    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(vi.mocked(ensureMeetingNotebook).mock.calls[0][0].title).toBe("Eli Mentee with Mia Mentor · Ultrasound Education (26F)");
  });

  it("keeps the plain title when the other notebooks are another term or the same project", async () => {
    m.page.findMany.mockResolvedValue([
      { notebookKey: "mentorship:u_mentor:u_mentee:p_other:t_old:d1" },
      { notebookKey: "mentorship:u_mentor:u_mentee:p1:t1:d2" },
    ]);

    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(vi.mocked(ensureMeetingNotebook).mock.calls[0][0].title).toBe("Eli Mentee with Mia Mentor (26F)");
  });

  it("only looks at live notebooks of this mentor and mentee", async () => {
    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(m.page.findMany).toHaveBeenCalledWith({
      where: { notebookKey: { startsWith: "mentorship:u_mentor:u_mentee:" }, archivedAt: null },
      select: { notebookKey: true },
    });
  });

  it("titles with the project when given one", () => {
    expect(pairNotebookTitle("Eli Mentee", "Mia Mentor", "26F", "Connect Baltimore (pt. 2)")).toBe(
      "Eli Mentee with Mia Mentor · Connect Baltimore (pt. 2) (26F)",
    );
  });

  it("makes the term subfolder under the receiver, named by the pair's term code", async () => {
    vi.mocked(resolveFilingFolder).mockResolvedValue({ folderId: "f_recv", viaReceiver: true });

    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(ensureSubfolder).toHaveBeenCalledWith("f_recv", "26F", "u_core");
  });

  it("makes the term subfolder under the Mentorship root when no receiver folder is marked", async () => {
    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(ensureSubfolder).toHaveBeenCalledWith("root_m", "26F", "u_core");
  });

  it("files at the filing folder itself when the term row is gone or there is no folder", async () => {
    m.term.findUnique.mockResolvedValue(null);
    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });
    expect(vi.mocked(ensureMeetingNotebook).mock.calls[0][0]).toMatchObject({ parentPageId: "root_m" });

    m.term.findUnique.mockResolvedValue({ code: "26F" });
    vi.mocked(resolveFilingFolder).mockResolvedValue({ folderId: null, viaReceiver: false });
    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });
    expect(vi.mocked(ensureMeetingNotebook).mock.calls[1][0]).toMatchObject({ parentPageId: null });
    expect(ensureSubfolder).not.toHaveBeenCalled();
  });

  it("leaves the notebook's access unchanged: still restricted with the same shares", async () => {
    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(vi.mocked(ensureMeetingNotebook).mock.calls[0][0]).toMatchObject({ restricted: true });
    expect(m.pageShare.upsert).toHaveBeenCalledTimes(2);
  });

  it("makes no folder when the notebook already exists", async () => {
    m.page.findUnique.mockResolvedValue({ id: "nb_old", archivedAt: null });

    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(ensureSubfolder).not.toHaveBeenCalled();
    expect(resolveFilingFolder).not.toHaveBeenCalled();
  });

  it("starts a fresh notebook when the old one for the key is in the trash", async () => {
    m.page.findUnique.mockResolvedValue({ id: "nb_trashed", archivedAt: new Date() });

    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(ensureMeetingNotebook).toHaveBeenCalledTimes(1);
  });

  it("shares Edit with the mentor and the Core group on the notebook", async () => {
    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    const created = m.pageShare.upsert.mock.calls.map((c: any[]) => c[0].create);
    expect(created).toEqual(
      expect.arrayContaining([
        { pageId: "nb1", principalType: "User", principalId: "u_mentor", permission: "Edit", createdById: "u_core" },
        { pageId: "nb1", principalType: "Group", principalId: "g_core", permission: "Edit", createdById: "u_core" },
      ]),
    );
    expect(created).toHaveLength(2);
  });

  it("writes shares with an upsert, so two creators racing on the key cannot collide", async () => {
    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    for (const [arg] of m.pageShare.upsert.mock.calls) {
      expect(arg.where.pageId_principalType_principalId.pageId).toBe("nb1");
      expect(arg.update).toEqual({});
    }
  });

  it("falls back to placeholder names when a user or term row is gone", async () => {
    m.user.findUnique.mockResolvedValue(null);
    m.term.findUnique.mockResolvedValue(null);

    await ensurePairNotebook({ ...PAIR, actorId: "u_core" });

    expect(vi.mocked(ensureMeetingNotebook).mock.calls[0][0].title).toBe("Unknown mentee with Unknown mentor (?)");
  });

  it("refuses to share when the Core group is missing", async () => {
    m.groupDefinition.findUnique.mockResolvedValue(null);

    await expect(ensurePairNotebook({ ...PAIR, actorId: "u_core" })).rejects.toThrow("Core group is missing");
  });
});

describe("ensureMentorNotePage", () => {
  it("returns the existing page without touching anything", async () => {
    expect(await ensureMentorNotePage({ ...NOTE, pageId: "p_done" }, "u_mentor")).toEqual({ pageId: "p_done" });

    expect(createNotebookTab).not.toHaveBeenCalled();
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("creates a FreeForm week tab in the pair notebook ordered by weekOf", async () => {
    await ensureMentorNotePage(NOTE, "u_mentor");

    expect(createNotebookTab).toHaveBeenCalledWith({
      notebookId: "nb1",
      title: "Week of Oct 12, 2026",
      createdById: "u_mentor",
      meetingOccurrenceStart: NOTE.weekOf,
    });
  });

  it("shares Edit with the author and the Core group on the tab as well as the notebook", async () => {
    await ensureMentorNotePage(NOTE, "u_mentor");

    const tabShares = m.pageShare.upsert.mock.calls
      .map((c: any[]) => c[0].create)
      .filter((c: any) => c.pageId === "tab1");
    expect(tabShares).toEqual(
      expect.arrayContaining([
        { pageId: "tab1", principalType: "User", principalId: "u_mentor", permission: "Edit", createdById: "u_mentor" },
        { pageId: "tab1", principalType: "Group", principalId: "g_core", permission: "Edit", createdById: "u_mentor" },
      ]),
    );
    expect(tabShares).toHaveLength(2);
  });

  it("shares with the note's author, not the actor, when Core migrates someone else's note", async () => {
    await ensureMentorNotePage(NOTE, "u_core");

    const tabUserShare = m.pageShare.upsert.mock.calls
      .map((c: any[]) => c[0].create)
      .find((c: any) => c.pageId === "tab1" && c.principalType === "User");
    expect(tabUserShare.principalId).toBe("u_mentor");
  });

  it("claims the note for the new tab and never renames any room", async () => {
    expect(await ensureMentorNotePage(NOTE, "u_mentor")).toEqual({ pageId: "tab1" });

    expect(m.mentorNote.updateMany).toHaveBeenCalledWith({ where: { id: "n1", pageId: null }, data: { pageId: "tab1" } });
    expect(m.collabDocument.updateMany).not.toHaveBeenCalled();
    expect(m.collabDocumentVersion.updateMany).not.toHaveBeenCalled();
  });

  it("a lost claim race deletes the new tab and returns the winner's page", async () => {
    m.mentorNote.updateMany.mockResolvedValue({ count: 0 });
    m.mentorNote.findUniqueOrThrow.mockResolvedValue({ pageId: "tab_winner" });

    expect(await ensureMentorNotePage(NOTE, "u_mentor")).toEqual({ pageId: "tab_winner" });

    expect(m.page.delete).toHaveBeenCalledWith({ where: { id: "tab1" } });
  });

  it("seeds the tab's room from the given blocks", async () => {
    await ensureMentorNotePage(NOTE, "u_mentor", { seed: BLOCKS });

    expect(replaceCollabDocContent).toHaveBeenCalledWith("doc:tab1:body", BLOCKS, "u_mentor");
  });

  it("maps legacy ProseMirror template JSON to blocks when seeding", async () => {
    const pm = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Legacy" }] }] };

    await ensureMentorNotePage(NOTE, "u_mentor", { seed: pm });

    const written = vi.mocked(replaceCollabDocContent).mock.calls[0][1] as any[];
    expect(JSON.stringify(written)).toContain("Legacy");
  });

  it("writes no room for an empty note", async () => {
    await ensureMentorNotePage(NOTE, "u_mentor", { seed: {} });

    expect(replaceCollabDocContent).not.toHaveBeenCalled();
  });

  it("deletes the new tab and rethrows when the claim fails", async () => {
    m.mentorNote.updateMany.mockRejectedValue(new Error("db down"));

    await expect(ensureMentorNotePage(NOTE, "u_mentor")).rejects.toThrow("db down");

    expect(m.page.delete).toHaveBeenCalledWith({ where: { id: "tab1" } });
  });
});

describe("archiveMentorNotePage", () => {
  it("trashes the page of a deleted note", async () => {
    await archiveMentorNotePage("tab1");

    expect(trashPage).toHaveBeenCalledWith({ pageId: "tab1", actorId: null, subtree: false });
  });

  it("does nothing for a note that never had a page", async () => {
    await archiveMentorNotePage(null);

    expect(trashPage).not.toHaveBeenCalled();
  });
});

__txBefore(() => {
  (__txDb as any).$transaction = vi.fn((arg: any) => (typeof arg === "function" ? arg(__txDb) : Promise.all(arg)));
});
