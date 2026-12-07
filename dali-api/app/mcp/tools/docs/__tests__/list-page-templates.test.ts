import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: {
      findMany: vi.fn(),
    },
  },
}));

vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  isProjectMember: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isLabMemberOrAlum, isProjectMember } from "~/lib/roles";
import {
  LIST_PAGE_TEMPLATES_TOOL,
  runListPageTemplates,
  ListPageTemplatesError,
} from "~/mcp/tools/docs/list-page-templates";

const mockPrisma = prisma as unknown as {
  page: { findMany: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("list_page_templates", () => {
  it("requires the mcp:read scope", () => {
    expect(LIST_PAGE_TEMPLATES_TOOL.requiredScope).toBe("mcp:read");
  });

  it("rejects Project scope without workspaceId", async () => {
    await expect(
      runListPageTemplates("u1", { workspaceType: "Project" }),
    ).rejects.toMatchObject({ name: "ListPageTemplatesError", status: 400 });
  });

  it("returns empty list when caller has no access", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
    const out = await runListPageTemplates("u1", { workspaceType: "Lab" });
    expect(out).toEqual({ templates: [] });
    expect(mockPrisma.page.findMany).not.toHaveBeenCalled();
  });

  it("returns templates for lab members", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "t1", title: "Project Charter", iconEmoji: "📋" },
    ]);

    const out = await runListPageTemplates("u1", { workspaceType: "Lab" });
    expect(out.templates).toHaveLength(1);
    expect(out.templates[0]).toMatchObject({ id: "t1", title: "Project Charter" });
  });

  it("offers the Core scope and lists Core templates only to Core", async () => {
    expect(LIST_PAGE_TEMPLATES_TOOL.inputSchema.properties.workspaceType.enum).toContain("Core");
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await runListPageTemplates("u1", { workspaceType: "Core" })).toEqual({ templates: [] });
    expect(mockPrisma.page.findMany).not.toHaveBeenCalled();
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.page.findMany.mockResolvedValue([{ id: "c1", title: "Core agenda", iconEmoji: null }]);
    const out = await runListPageTemplates("core-1", { workspaceType: "Core" });
    expect(out.templates[0]).toMatchObject({ id: "c1" });
    expect(mockPrisma.page.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ workspaceType: "Core", workspaceId: null }) }),
    );
  });

  it("returns templates for project members", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "t2", title: "Sprint Plan", iconEmoji: null },
    ]);

    const out = await runListPageTemplates("u1", { workspaceType: "Project", workspaceId: "proj1" });
    expect(out.templates[0]).toMatchObject({ id: "t2", iconEmoji: null });
    expect(mockPrisma.page.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ workspaceType: "Project", workspaceId: "proj1", isTemplate: true }),
      }),
    );
  });

  it("lists the caller's own private templates for the Member scope, ignoring any workspaceId", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.page.findMany.mockResolvedValue([{ id: "t3", title: "My 1:1", iconEmoji: null }]);

    const out = await runListPageTemplates("u1", { workspaceType: "Member", workspaceId: "u2" });

    expect(out.templates).toEqual([{ id: "t3", title: "My 1:1", iconEmoji: null }]);
    expect(mockPrisma.page.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ workspaceType: "Member", workspaceId: "u1" }) }),
    );
  });

  it("Core always gets access", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.page.findMany.mockResolvedValue([]);
    const out = await runListPageTemplates("u1", { workspaceType: "Lab" });
    expect(out.templates).toEqual([]);
    expect(mockPrisma.page.findMany).toHaveBeenCalled();
  });
});
