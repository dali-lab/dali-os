import { describe, it, expect, beforeEach, vi } from "vitest";

// Stub the registry so the BY_NAME map side-effect doesn't pull in every tool module.
vi.mock("~/mcp/registry", () => {
  class McpInvalidError extends Error {
    status: number;
    constructor(message = "Invalid params") { super(message); this.name = "McpInvalidError"; this.status = 400; }
  }
  function requireForAction(action: string, args: Record<string, unknown>, spec: Record<string, string[]>) {
    const required = spec[action];
    if (!required) throw new McpInvalidError(`Unknown action '${action}'. Expected one of: ${Object.keys(spec).join(", ")}`);
    const missing = required.filter((k) => args[k] === undefined || args[k] === null);
    if (missing.length) throw new McpInvalidError(`action '${action}' requires: ${missing.join(", ")}`);
  }
  return { requireForAction, REGISTRY_TOOLS: [], findRegistryTool: () => undefined, registryToolDefs: () => [] };
});
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn() };
});
vi.mock("~/drive/lib/doc-tags.server", () => ({
  createDocTag: vi.fn(),
  archiveDocTag: vi.fn(),
  setDocTag: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { archiveDocTag, createDocTag, setDocTag } from "~/drive/lib/doc-tags.server";
import {
  LIST_DOC_TAGS_TOOL,
  MANAGE_DOC_TAGS_TOOL,
  APPLY_DOC_TAG_TOOL,
  runListDocTags,
  runManageDocTags,
  runApplyDocTag,
  DocTagError,
} from "~/mcp/tools/docs/doc-tags";

const mockPrisma = prisma as unknown as {
  docTag: {
    findMany: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  page: { findUnique: ReturnType<typeof vi.fn> };
  projectFile: { findUnique: ReturnType<typeof vi.fn> };
};

// Ensure the auto-mock populates all model sub-methods (vi.mock("~/lib/db.server") may omit some).
beforeEach(() => {
  const mp = mockPrisma as Record<string, Record<string, unknown>>;
  for (const [model, methods] of [
    ["docTag", ["findMany", "findUnique", "create", "update"]],
    ["page", ["findUnique"]],
    ["projectFile", ["findUnique"]],
  ] as [string, string[]][]) {
    if (!mp[model]) mp[model] = {};
    for (const m of methods) {
      if (!mp[model][m]) mp[model][m] = vi.fn();
    }
  }
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("list_doc_tags", () => {
  it("requires the mcp:read scope", () => {
    expect(LIST_DOC_TAGS_TOOL.requiredScope).toBe("mcp:read");
  });

  it("returns active tags for any authenticated caller", async () => {
    mockPrisma.docTag.findMany.mockResolvedValue([
      { id: "t1", label: "Design", slug: "design", color: "#blue" },
    ]);

    const out = await runListDocTags("u1", {} as never);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ label: "Design" });
  });
});

describe("manage_doc_tags", () => {
  it("requires the mcp:admin scope", () => {
    expect(MANAGE_DOC_TAGS_TOOL.requiredScope).toBe("mcp:admin");
  });

  it("rejects non-Core callers", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runManageDocTags("u1", { action: "create", label: "Test" }),
    ).rejects.toMatchObject({ name: "DocTagError", status: 403 });
  });

  it("creates a tag through the owner as mcp", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const tag = { id: "t-new", label: "Design", slug: "design", color: null };
    vi.mocked(createDocTag).mockResolvedValue({ ok: true, tag, revived: false });

    const out = await runManageDocTags("u1", { action: "create", label: "Design", color: "teal" });
    expect(out).toEqual(tag);
    expect(createDocTag).toHaveBeenCalledWith({ label: "Design", color: "teal", actorId: "u1", via: "mcp" });
  });

  it("returns the revived tag", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const tag = { id: "t1", label: "Design", slug: "design", color: null };
    vi.mocked(createDocTag).mockResolvedValue({ ok: true, tag, revived: true });
    expect(await runManageDocTags("u1", { action: "create", label: "Design" })).toEqual(tag);
  });

  it("409s when the owner reports the tag exists", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(createDocTag).mockResolvedValue({ ok: false, reason: "exists" });
    await expect(runManageDocTags("u1", { action: "create", label: "Design" })).rejects.toMatchObject({
      name: "DocTagError",
      status: 409,
    });
  });

  it("archives through the owner as mcp", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docTag.findUnique.mockResolvedValue({ id: "t1", archivedAt: null });
    expect(await runManageDocTags("u1", { action: "archive", tagId: "t1" })).toEqual({ ok: true });
    expect(archiveDocTag).toHaveBeenCalledWith({ tagId: "t1", actorId: "u1", via: "mcp" });
  });

  it("404s archiving an unknown tag and 400s an already archived one", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docTag.findUnique.mockResolvedValue(null);
    await expect(runManageDocTags("u1", { action: "archive", tagId: "x" })).rejects.toMatchObject({ status: 404 });
    mockPrisma.docTag.findUnique.mockResolvedValue({ id: "t1", archivedAt: new Date() });
    await expect(runManageDocTags("u1", { action: "archive", tagId: "t1" })).rejects.toMatchObject({ status: 400 });
    expect(archiveDocTag).not.toHaveBeenCalled();
  });
});

describe("apply_doc_tag", () => {
  it("requires the mcp:write scope", () => {
    expect(APPLY_DOC_TAG_TOOL.requiredScope).toBe("mcp:write");
  });

  it("rejects non-Core callers", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runApplyDocTag("u1", { targetType: "doc", targetId: "p1", tagId: "t1", action: "add" }),
    ).rejects.toMatchObject({ name: "DocTagError", status: 403 });
  });

  it("returns 404 for an unknown tag", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docTag.findUnique.mockResolvedValue(null);
    await expect(
      runApplyDocTag("u1", { targetType: "doc", targetId: "p1", tagId: "missing", action: "add" }),
    ).rejects.toMatchObject({ name: "DocTagError", status: 404 });
  });

  it("adds a tag to a doc for Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docTag.findUnique.mockResolvedValue({ id: "t1" });
    mockPrisma.page.findUnique.mockResolvedValue({ workspaceType: "Lab", archivedAt: null });

    const out = await runApplyDocTag("u1", { targetType: "doc", targetId: "p1", tagId: "t1", action: "add" });
    expect(out).toEqual({ ok: true });
    expect(setDocTag).toHaveBeenCalledWith({
      targetType: "doc",
      targetId: "p1",
      tagId: "t1",
      op: "add",
      actorId: "u1",
      via: "mcp",
    });
  });

  it("takes its verb as action, not op", () => {
    const schema = APPLY_DOC_TAG_TOOL.inputSchema;
    expect(schema.properties.action.enum).toEqual(["add", "remove"]);
    expect(schema.required).toContain("action");
    expect(schema.properties).not.toHaveProperty("op");
  });

  it("removes a tag from a doc for Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docTag.findUnique.mockResolvedValue({ id: "t1" });
    mockPrisma.page.findUnique.mockResolvedValue({ workspaceType: "Lab", archivedAt: null });

    const out = await runApplyDocTag("u1", { targetType: "doc", targetId: "p1", tagId: "t1", action: "remove" });
    expect(out).toEqual({ ok: true });
    expect(setDocTag).toHaveBeenCalledWith(expect.objectContaining({ targetType: "doc", op: "remove", via: "mcp" }));
  });

  it("tags a file through the owner", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docTag.findUnique.mockResolvedValue({ id: "t1" });
    mockPrisma.projectFile.findUnique.mockResolvedValue({ archivedAt: null });
    await runApplyDocTag("u1", { targetType: "file", targetId: "f1", tagId: "t1", action: "add" });
    expect(setDocTag).toHaveBeenCalledWith({
      targetType: "file",
      targetId: "f1",
      tagId: "t1",
      op: "add",
      actorId: "u1",
      via: "mcp",
    });
  });

  it("404s an archived doc without tagging", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.docTag.findUnique.mockResolvedValue({ id: "t1" });
    mockPrisma.page.findUnique.mockResolvedValue({ workspaceType: "Lab", archivedAt: new Date() });
    await expect(
      runApplyDocTag("u1", { targetType: "doc", targetId: "p1", tagId: "t1", action: "add" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(setDocTag).not.toHaveBeenCalled();
  });
});
