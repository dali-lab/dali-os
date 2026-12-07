import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
import { prisma as __txDb } from "~/lib/db.server";
import { beforeEach as __txBefore } from "vitest";

vi.mock("~/mcp/registry", () => {
  class McpInvalidError extends Error {
    status: number;
    constructor(message = "Invalid params") {
      super(message);
      this.name = "McpInvalidError";
      this.status = 400;
    }
  }
  function requireForAction(action: string, args: Record<string, unknown>, spec: Record<string, string[]>) {
    const required = spec[action];
    if (!required) throw new McpInvalidError(`Unknown action '${action}'`);
    const missing = required.filter((k) => args[k] === undefined || args[k] === null);
    if (missing.length) throw new McpInvalidError(`action '${action}' requires: ${missing.join(", ")}`);
  }
  return { requireForAction, REGISTRY_TOOLS: [], findRegistryTool: () => undefined, registryToolDefs: () => [] };
});

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    projectFile: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    form: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    emailTemplate: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  isProjectMember: vi.fn(),
}));

vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
  PAGE_ACCESS_SELECT: { id: true },
}));

vi.mock("~/lib/fileAccess.server", () => ({
  canEditFile: vi.fn(),
}));

vi.mock("~/lib/audit", () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/calendar/lib/notebooks.server", () => ({ trashNotebook: vi.fn() }));
vi.mock("~/members/lib/personal-notes-actions.server", () => ({ archiveNote: vi.fn() }));
vi.mock("~/members/lib/personal-notes.server", () => ({
  requireNoteOwner: vi.fn(),
  NoteForbiddenError: class NoteForbiddenError extends Error {},
  NoteNotFoundError: class NoteNotFoundError extends Error {},
}));
vi.mock("~/forms/lib/form-page.server", () => ({
  deleteForm: vi.fn(),
  setFormArchived: vi.fn(),
}));

// Mock the dynamic import for formDeletionBlockers
vi.mock("~/forms/lib/form-usages.server", () => ({
  formDeletionBlockers: vi.fn().mockResolvedValue([]),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { canEditFile } from "~/lib/fileAccess.server";
import {
  LIST_DRIVE_TRASH_TOOL,
  runListDriveTrash,
} from "~/mcp/tools/docs/list-drive-trash";

const mockPrisma = prisma as unknown as {
  page: {
    findMany: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  projectFile: {
    findMany: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  form: {
    findMany: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  emailTemplate: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.form.findMany.mockResolvedValue([]);
});

// ─── list_drive_trash ─────────────────────────────────────────────────────────

describe("list_drive_trash", () => {
  it("requires the mcp:read scope", () => {
    expect(LIST_DRIVE_TRASH_TOOL.requiredScope).toBe("mcp:read");
  });

  it("returns accessible archived items sorted by archivedAt desc", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ id: "f1", archivedAt: new Date() });
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "p1", title: "Old doc", archivedAt: new Date("2026-01-01"), kind: "FreeForm" },
    ]);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: false, canEdit: false } as never);
    mockPrisma.projectFile.findMany.mockResolvedValue([]);
    mockPrisma.form.findMany.mockResolvedValue([
      { id: "f1", name: "App Form", archivedAt: new Date("2026-03-01") },
    ]);

    const out = await runListDriveTrash("u1");
    expect(out.items).toHaveLength(2);
    expect(out.items[0].id).toBe("f1"); // newer archivedAt
    expect(out.items[1].id).toBe("p1");
  });

  it("includes archived notebooks", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "nb1", title: "Weekly sync", archivedAt: new Date("2026-01-01"), kind: "Notebook" },
    ]);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: false, canEdit: false } as never);
    mockPrisma.projectFile.findMany.mockResolvedValue([]);

    const out = await runListDriveTrash("u1");
    expect(out.items.map((i) => i.id)).toEqual(["nb1"]);
    expect(mockPrisma.page.findMany.mock.calls[0][0].where.kind.in).toContain("Notebook");
  });

  it("excludes pages the caller cannot view", async () => {
    mockPrisma.page.findMany.mockResolvedValue([
      { id: "p1", title: "Secret", archivedAt: new Date("2026-01-01"), kind: "FreeForm" },
    ]);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canComment: false, canEdit: false } as never);
    mockPrisma.projectFile.findMany.mockResolvedValue([]);

    const out = await runListDriveTrash("u1");
    expect(out.items).toHaveLength(0);
  });

  describe("paging and the scan bound", () => {
    const pageRow = (id: string, archivedAt: string) => ({ id, title: id, archivedAt: new Date(archivedAt), kind: "FreeForm" });

    it("filters by access before paging, so a page is full of visible items", async () => {
      mockPrisma.page.findMany.mockResolvedValue([
        pageRow("p1", "2026-05-05"),
        pageRow("hidden", "2026-05-04"),
        pageRow("p2", "2026-05-03"),
        pageRow("p3", "2026-05-02"),
      ]);
      mockPrisma.projectFile.findMany.mockResolvedValue([]);
      vi.mocked(getPageAccess).mockImplementation((async (_u: string, id: string) => ({
        canView: id !== "hidden", canComment: false, canEdit: false,
      })) as never);

      const first = await runListDriveTrash("u1", { limit: 2 });
      expect(first.items.map((i) => i.id)).toEqual(["p1", "p2"]);
      expect(first.page).toMatchObject({ hasMore: true, limit: 2, total: 3 });

      const second = await runListDriveTrash("u1", { limit: 2, cursor: first.page.nextCursor! });
      expect(second.items.map((i) => i.id)).toEqual(["p3"]);
      expect(second.page).toMatchObject({ nextCursor: null, hasMore: false });
    });

    it("breaks archivedAt ties by id so pages do not shift", async () => {
      mockPrisma.page.findMany.mockResolvedValue([pageRow("b", "2026-05-05"), pageRow("a", "2026-05-05")]);
      mockPrisma.projectFile.findMany.mockResolvedValue([]);
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: false, canEdit: false } as never);
      const out = await runListDriveTrash("u1");
      expect(out.items.map((i) => i.id)).toEqual(["a", "b"]);
    });

    it("bounds each kind's scan at 500 newest rows with an id tiebreak", async () => {
      mockPrisma.page.findMany.mockResolvedValue([]);
      mockPrisma.projectFile.findMany.mockResolvedValue([]);
      await runListDriveTrash("u1");
      for (const model of [mockPrisma.page, mockPrisma.projectFile, mockPrisma.form]) {
        expect(model.findMany.mock.calls[0][0]).toMatchObject({
          take: 500,
          orderBy: [{ archivedAt: "desc" }, { id: "asc" }],
        });
      }
    });

    it("signals when a scan hit the bound and not when it did not", async () => {
      mockPrisma.projectFile.findMany.mockResolvedValue([]);
      mockPrisma.page.findMany.mockResolvedValue(Array.from({ length: 500 }, (_, i) => pageRow(`p${i}`, "2026-01-01")));
      vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canComment: false, canEdit: false } as never);
      expect((await runListDriveTrash("u1")).scanLimited).toBe(true);

      mockPrisma.page.findMany.mockResolvedValue([pageRow("p1", "2026-01-01")]);
      expect((await runListDriveTrash("u1")).scanLimited).toBe(false);
    });
  });
});

describe("forms follow page access", () => {
  const VIEW = { canView: true, canComment: false, canEdit: false } as never;
  const NONE = { canView: false, canComment: false, canEdit: false } as never;

  beforeEach(() => {
    mockPrisma.page.findUnique.mockResolvedValue({ id: "frm1", archivedAt: new Date() });
    mockPrisma.form.findUnique.mockResolvedValue({ id: "frm1", archivedAt: new Date() });
  });

  it("list_drive_trash shows only the archived forms whose page the caller can view", async () => {
    mockPrisma.page.findMany.mockResolvedValue([]);
    mockPrisma.projectFile.findMany.mockResolvedValue([]);
    mockPrisma.form.findMany.mockResolvedValue([
      { id: "seen", name: "Seen", archivedAt: new Date("2026-03-01") },
      { id: "hidden", name: "Hidden", archivedAt: new Date("2026-02-01") },
    ]);
    mockPrisma.page.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      archivedAt: new Date(),
    }));
    vi.mocked(getPageAccess).mockImplementation((async (_u: string, page: { id: string }) =>
      page.id === "seen" ? VIEW : NONE) as never);

    const out = await runListDriveTrash("u1");
    expect(out.items.map((i) => i.id)).toEqual(["seen"]);
    expect(getPageAccess).toHaveBeenCalledWith("u1", expect.objectContaining({ id: "seen" }), undefined, {
      includeArchived: true,
    });
  });
});
