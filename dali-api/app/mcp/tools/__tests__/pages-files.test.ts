import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/space-access.server", async () => {
  const { openSpaceMock, OPEN_OFFERING } = await import("~/lib/__tests__/space-access.mock");
  const { prisma } = await import("~/lib/db.server");
  return {
    ...openSpaceMock(),
    offeringSpaceState: async (userId: string, offeringId: string) => {
      const row = await (prisma as any).instructorAssignment.findFirst({ where: { userId, offeringId }, select: { id: true } });
      return { ...OPEN_OFFERING, instructor: !!row, pastReader: !!row };
    },
  };
});
vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn(), isLabMember: vi.fn() };
});
vi.mock("~/collab/read", () => ({
  readDocAsBlocks: vi.fn(),
}));
vi.mock("~/collab/write", () => ({
  replaceCollabDocContent: vi.fn(),
}));
vi.mock("~/lib/collabAuth.server", () => ({
  authorizeCollabDoc: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember, isLabMember } from "~/lib/roles";
import { readDocAsBlocks } from "~/collab/read";
import { authorizeCollabDoc } from "~/lib/collabAuth.server";
import { replaceCollabDocContent } from "~/collab/write";
import { LIST_PROJECT_PAGES_TOOL } from "~/mcp/tools/list-project-pages";
import { runReadPage, READ_PAGE_TOOL, ReadPageError } from "~/mcp/tools/read-page";
import { runCreatePage, CREATE_PAGE_TOOL, CreatePageError } from "~/mcp/tools/create-page";
import { LIST_PROJECT_FILES_TOOL } from "~/mcp/tools/list-project-files";
import { loadEditablePage, EditablePageError } from "~/mcp/tools/editable-page";
import { UPLOAD_PROJECT_FILE_TOOL } from "~/mcp/tools/upload-project-file";
import { GET_TASK_TOOL } from "~/mcp/tools/get-task";

const mockPrisma = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  page: {
    findUnique: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  projectFile: { findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  (mockPrisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma));
});

describe("pages + files tools", () => {
  it("scopes are right", () => {
    expect(LIST_PROJECT_PAGES_TOOL.requiredScope).toBe("mcp:read");
    expect(READ_PAGE_TOOL.requiredScope).toBe("mcp:read");
    expect(LIST_PROJECT_FILES_TOOL.requiredScope).toBe("mcp:read");
    expect(GET_TASK_TOOL.requiredScope).toBe("mcp:read");
  });

  it("read_page derives the doc:{id}:body room for app-created pages", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: false });
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1",
      title: "Notes",
      kind: "FreeForm",
      workspaceType: "Project",
      workspaceId: "p1",
      contentDocId: null,
      iconEmoji: null,
    });
    vi.mocked(readDocAsBlocks).mockResolvedValue([
      {
        id: "b1",
        type: "heading",
        props: { backgroundColor: "default", textColor: "default", textAlignment: "left", level: 1 },
        content: [{ type: "text", text: "Hi", styles: {} }],
        children: [],
      },
    ]);
    const out = await runReadPage("u1", { pageId: "pg1" });
    // Authorization is keyed on the page's own doc room, not any contentDocId.
    expect(authorizeCollabDoc).toHaveBeenCalledWith("u1", "doc:pg1:body");
    expect(readDocAsBlocks).toHaveBeenCalledWith("doc:pg1:body");
    expect(out.markdown.startsWith("# Hi")).toBe(true);
  });

  it("read_page prefers contentDocId when set (seeded pages)", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: false });
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1",
      title: "Handbook",
      kind: "FreeForm",
      workspaceType: "Lab",
      workspaceId: null,
      contentDocId: "page:lab-handbook",
      iconEmoji: null,
    });
    vi.mocked(readDocAsBlocks).mockResolvedValue([]);
    const out = await runReadPage("u1", { pageId: "pg1" });
    expect(readDocAsBlocks).toHaveBeenCalledWith("page:lab-handbook");
    expect(out.markdown).toBe("");
  });

  it("read_page returns long markdown in chunks that join back to the whole page", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: false });
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1", title: "Long", kind: "FreeForm", workspaceType: "Lab", workspaceId: null, contentDocId: null, iconEmoji: null,
    });
    const paragraph = (text: string) => ({ id: text, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] });
    vi.mocked(readDocAsBlocks).mockResolvedValue([paragraph("alpha bravo"), paragraph("charlie delta")] as never);

    const whole = await runReadPage("u1", { pageId: "pg1" });
    expect(whole.page).toEqual({ nextCursor: null, hasMore: false, limit: 50_000, total: whole.markdown.length });

    const first = await runReadPage("u1", { pageId: "pg1", limit: 10 });
    expect(first.markdown).toHaveLength(10);
    expect(first.page).toMatchObject({ hasMore: true, limit: 10, total: whole.markdown.length });

    let text = first.markdown;
    let cursor = first.page.nextCursor;
    while (cursor) {
      const next = await runReadPage("u1", { pageId: "pg1", limit: 10, cursor });
      text += next.markdown;
      cursor = next.page.nextCursor;
    }
    expect(text).toBe(whole.markdown);
  });

  it("read_page 404s missing page", async () => {
    mockPrisma.page.findUnique.mockResolvedValue(null);
    await expect(runReadPage("u1", { pageId: "x" })).rejects.toBeInstanceOf(ReadPageError);
  });

  it("read_page denies callers not authorized on the page's workspace", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: false, readOnly: false });
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1",
      title: "Secret",
      kind: "FreeForm",
      workspaceType: "EducationOffering",
      workspaceId: "off1",
      contentDocId: null,
      iconEmoji: null,
    });
    await expect(
      runReadPage("u1", { pageId: "pg1" }),
    ).rejects.toMatchObject({ name: "ReadPageError", status: 403 });
    expect(readDocAsBlocks).not.toHaveBeenCalled();
  });

  it("create_page rejects a non-Folder parent (app nesting rule)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "parent",
      parentPageId: null,
      workspaceType: "Project",
      workspaceId: "p1",
      kind: "FreeForm",
      archivedAt: null,
    });
    await expect(
      runCreatePage("u1", { projectId: "p1", title: "x", parentPageId: "parent" }),
    ).rejects.toThrow(/inside a folder/);
  });

  it("create_page nests a folder inside a folder, like the Drive", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "f1",
      parentPageId: null,
      workspaceType: "Project",
      workspaceId: "p1",
      kind: "Folder",
      archivedAt: null,
    });
    mockPrisma.page.findFirst.mockResolvedValue(null);
    mockPrisma.page.create.mockResolvedValue({ id: "f2" });
    const out = await runCreatePage("u1", { projectId: "p1", title: "Specs", kind: "Folder", parentPageId: "f1" });
    expect(out).toMatchObject({ id: "f2", kind: "Folder", parentPageId: "f1" });
  });

  it("create_page rejects content on a Folder", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runCreatePage("u1", { projectId: "p1", title: "x", kind: "Folder", content: "# hi" }),
    ).rejects.toBeInstanceOf(CreatePageError);
  });

  it("create_page creates a top-level page", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.page.findFirst.mockResolvedValue({ position: 3 });
    mockPrisma.page.create.mockResolvedValue({ id: "pg-new" });
    const out = await runCreatePage("u1", { projectId: "p1", title: "Plan" });
    expect(out).toMatchObject({ id: "pg-new", kind: "FreeForm", parentPageId: null, position: 4 });
    expect(replaceCollabDocContent).not.toHaveBeenCalled();
  });

  it("create_page with content seeds the body via the collab write pipeline", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.page.findFirst.mockResolvedValue(null);
    mockPrisma.page.create.mockResolvedValue({ id: "pg-new" });
    const out = await runCreatePage("u1", {
      projectId: "p1",
      title: "Imported",
      content: "# Hello\n\nWorld",
    });
    expect(out.id).toBe("pg-new");
    // Markdown seeds convert to block JSON before the collab write.
    expect(replaceCollabDocContent).toHaveBeenCalledWith(
      "doc:pg-new:body",
      expect.arrayContaining([expect.objectContaining({ type: "heading" })]),
      "u1",
      "agent",
    );
  });

  it("loadEditablePage rejects folders and trashed pages", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1",
      kind: "Folder",
      workspaceType: "Project",
      workspaceId: "p1",
      contentDocId: null,
      archivedAt: null,
    });
    await expect(
      loadEditablePage("u1", "pg1"),
    ).rejects.toBeInstanceOf(EditablePageError);

    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1",
      kind: "FreeForm",
      workspaceType: "Project",
      workspaceId: "p1",
      contentDocId: null,
      archivedAt: new Date(),
    });
    await expect(
      loadEditablePage("u1", "pg1"),
    ).rejects.toThrow(/manage_drive_trash/);
  });

  it("create_page returns warnings for references it wrote as plain text", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.page.findFirst.mockResolvedValue(null);
    mockPrisma.page.create.mockResolvedValue({ id: "pg-new" });
    vi.mocked(prisma.user.findMany).mockResolvedValue([] as never);
    const out = await runCreatePage("u1", { projectId: "p1", title: "Imported", content: "cc [@Partner](/members/x9)" });
    expect((out as { warnings?: string[] }).warnings).toEqual(['No member with id x9: "Partner" was written as plain text']);
    const [, blocks] = vi.mocked(replaceCollabDocContent).mock.calls[0]!;
    expect((blocks as any[])[0].content.map((c: any) => c.type)).toEqual(["text", "text"]);
  });

  it("create_page without content checks nothing and has no warnings", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.page.findFirst.mockResolvedValue(null);
    mockPrisma.page.create.mockResolvedValue({ id: "pg-new" });
    const out = await runCreatePage("u1", { projectId: "p1", title: "Empty" });
    expect(out).not.toHaveProperty("warnings");
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it("read_page writes mentions as links that edit_content reads back", async () => {
    vi.mocked(authorizeCollabDoc).mockResolvedValue({ allowed: true, readOnly: false });
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1", title: "T", kind: "FreeForm", workspaceType: "Lab", workspaceId: null, contentDocId: null, iconEmoji: null,
    });
    vi.mocked(readDocAsBlocks).mockResolvedValue([
      {
        id: "b",
        type: "paragraph",
        props: {},
        content: [
          { type: "mention", props: { id: "u2", label: "ana" } },
          { type: "text", text: " ", styles: {} },
          { type: "pageMention", props: { pageId: "pg9", label: "Plan" } },
        ],
        children: [],
      },
    ] as never);
    const out = await runReadPage("u1", { pageId: "pg1" });
    expect(out.markdown.trim()).toBe("[@ana](/members/u2) [Plan](/documents/pg9)");
  });

  it("loadEditablePage denies callers who are neither Core nor staffed", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1",
      kind: "FreeForm",
      workspaceType: "Project",
      workspaceId: "p1",
      contentDocId: null,
      archivedAt: null,
    });
    await expect(loadEditablePage("u1", "pg1")).rejects.toMatchObject({ status: 403 });
    expect(isProjectMember).toHaveBeenCalledWith("u1", "p1", undefined);
  });

  describe("loadEditablePage on education material pages", () => {
    const materialPage = {
      id: "mat1",
      kind: "FreeForm",
      workspaceType: "EducationOffering",
      workspaceId: "off1",
      contentDocId: null,
      archivedAt: null,
    };
    const instructorLookup = () =>
      (prisma as unknown as { instructorAssignment: { findFirst: ReturnType<typeof vi.fn> } })
        .instructorAssignment.findFirst;

    it("lets Core (and so Admins) edit", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      mockPrisma.page.findUnique.mockResolvedValue(materialPage);
      const page = await loadEditablePage("u1", "mat1");
      expect(page.id).toBe("mat1");
    });

    it("lets an instructor assigned to the offering edit", async () => {
      vi.mocked(isCore).mockResolvedValue(false);
      instructorLookup().mockResolvedValue({ id: "ia1" });
      mockPrisma.page.findUnique.mockResolvedValue(materialPage);
      const page = await loadEditablePage("u1", "mat1");
      expect(page.id).toBe("mat1");
      expect(instructorLookup()).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: "u1", offeringId: "off1" } }),
      );
    });

    it("refuses a member who is not an instructor on the offering", async () => {
      vi.mocked(isCore).mockResolvedValue(false);
      instructorLookup().mockResolvedValue(null);
      vi.mocked(isLabMember).mockResolvedValue(true);
      mockPrisma.page.findUnique.mockResolvedValue(materialPage);
      await expect(loadEditablePage("u1", "mat1")).rejects.toMatchObject({ status: 403 });
    });
  });

  it("loadEditablePage allows non-Core members staffed on the project (web parity)", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.page.findUnique.mockResolvedValue({
      id: "pg1",
      kind: "FreeForm",
      workspaceType: "Project",
      workspaceId: "p1",
      contentDocId: null,
      archivedAt: null,
    });
    const page = await loadEditablePage("u1", "pg1");
    expect(page.id).toBe("pg1");
  });

  it("create_page allows non-Core members staffed on the project (web parity)", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.page.findFirst.mockResolvedValue(null);
    mockPrisma.page.create.mockResolvedValue({ id: "pg-new" });
    const out = await runCreatePage("u1", { projectId: "p1", title: "Member doc" });
    expect(out.id).toBe("pg-new");
    expect(isProjectMember).toHaveBeenCalledWith("u1", "p1");
  });
});
