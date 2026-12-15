import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/mcp/registry", async () => ({ requireForAction: (await import("~/mcp/errors")).requireForAction }));
vi.mock("~/lib/db.server", () => ({ prisma: { page: { findUnique: vi.fn(), update: vi.fn() } } }));
vi.mock("~/drive/lib/drive-items.server", () => ({ moveItem: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isLabMember: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/drive/lib/page-copy.server", () => ({ duplicatePage: vi.fn() }));
vi.mock("~/lib/user-pages.server", () => ({ setFavorite: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/mcp/tools/access", () => ({ canEditProject: vi.fn() }));
vi.mock("~/mcp/tools/update-page", () => ({ runUpdatePage: vi.fn() }));
vi.mock("~/drive/lib/item-access.server", () => ({ lockedOutByLimitedFolder: vi.fn() }));
vi.mock("~/drive/lib/page-pin.server", () => ({ setPagePinned: vi.fn() }));

import { moveItem } from "~/drive/lib/drive-items.server";
import { prisma } from "~/lib/db.server";
import { canEditProject } from "~/mcp/tools/access";
import { lockedOutByLimitedFolder } from "~/drive/lib/item-access.server";
import { setPagePinned } from "~/drive/lib/page-pin.server";
import { MANAGE_PAGE_TOOL_DEF, runManagePage } from "~/mcp/tools/docs/manage-page";

const from = { workspaceType: "Lab" as const, workspaceId: null, parentPageId: null };
const moved = (clearedReceivers: string[] = []) => ({
  ok: true as const,
  from,
  to: from,
  workspaceChanged: false,
  renamedTo: null,
  descendants: 0,
  files: 0,
  clearedReceivers,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(moveItem).mockResolvedValue(moved());
});

describe("manage_page move goes through the Drive's own move", () => {
  it("moves a folder into a nested folder as the caller", async () => {
    const result = await runManagePage("u1", { action: "move", pageId: "decks", parentPageId: "core-partners" });
    expect(moveItem).toHaveBeenCalledWith({
      item: { type: "page", id: "decks" },
      userId: "u1",
      via: "mcp",
      target: { folderId: "core-partners", beforeId: null },
    });
    expect(result).toEqual({ ok: true, clearedReceivers: [] });
  });

  it("moves to the top level and reorders before a sibling", async () => {
    await runManagePage("u1", { action: "move", pageId: "d1", parentPageId: null, beforeId: "d0" });
    expect(moveItem).toHaveBeenCalledWith(
      expect.objectContaining({ target: { folderId: null, beforeId: "d0" } }),
    );
  });

  it("treats a missing parentPageId as the top level", async () => {
    await runManagePage("u1", { action: "move", pageId: "d1" });
    expect(moveItem).toHaveBeenCalledWith(expect.objectContaining({ target: { folderId: null, beforeId: null } }));
  });

  it("passes a project destination with its id", async () => {
    await runManagePage("u1", { action: "move", pageId: "d1", parentPageId: null, workspaceType: "Project", workspaceId: "p1" });
    expect(moveItem).toHaveBeenCalledWith(
      expect.objectContaining({ target: { folderId: null, beforeId: null, drive: { workspaceType: "Project", workspaceId: "p1" } } }),
    );
  });

  it("refuses a course or project destination with no id", async () => {
    await expect(
      runManagePage("u1", { action: "move", pageId: "d1", parentPageId: null, workspaceType: "Project" }),
    ).rejects.toMatchObject({ name: "ManagePageError", status: 400 });
    expect(moveItem).not.toHaveBeenCalled();
  });

  it("sends a Lab destination with no workspace id, even if one is passed", async () => {
    await runManagePage("u1", { action: "move", pageId: "d1", parentPageId: null, workspaceType: "Lab", workspaceId: "p1" });
    expect(moveItem).toHaveBeenCalledWith(
      expect.objectContaining({ target: { folderId: null, beforeId: null, drive: { workspaceType: "Lab", workspaceId: null } } }),
    );
  });

  it("reports the receivers the move cleared", async () => {
    vi.mocked(moveItem).mockResolvedValue(moved(["f1", "c1"]));
    expect(await runManagePage("u1", { action: "move", pageId: "f1", parentPageId: null })).toEqual({
      ok: true,
      clearedReceivers: ["f1", "c1"],
    });
  });

  it("surfaces a refusal with its status and message", async () => {
    vi.mocked(moveItem).mockResolvedValue({ ok: false, status: 400, error: "Drive roots can't be moved" });
    await expect(runManagePage("u1", { action: "move", pageId: "root1", parentPageId: null })).rejects.toMatchObject({
      name: "ManagePageError",
      status: 400,
      message: "Drive roots can't be moved",
    });
  });

  it("surfaces a refusal that came back as a response", async () => {
    vi.mocked(moveItem).mockResolvedValue({
      ok: false,
      response: Response.json({ error: "You can't manage this notebook" }, { status: 403 }),
    });
    await expect(runManagePage("u1", { action: "move", pageId: "d1", parentPageId: "nb1" })).rejects.toMatchObject({
      status: 403,
      message: "You can't manage this notebook",
    });
  });
});

describe("manage_page actions", () => {
  it("does not offer shortcut actions", () => {
    const actions = (MANAGE_PAGE_TOOL_DEF.inputSchema.properties.action as { enum: string[] }).enum;
    expect(actions).toEqual(["update", "pin", "move", "duplicate", "favorite", "set_template", "typography"]);
  });
});

describe("manage_page pin inside a limited folder", () => {
  beforeEach(() => {
    vi.mocked(prisma.page.findUnique).mockResolvedValue({ id: "p1", workspaceType: "Project", workspaceId: "proj", archivedAt: null } as never);
    vi.mocked(canEditProject).mockResolvedValue(true);
  });

  it("refuses a project editor the folder shuts out", async () => {
    vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(true);
    await expect(runManagePage("u1", { action: "pin", pageId: "p1", pinned: true })).rejects.toMatchObject({ status: 403 });
    expect(lockedOutByLimitedFolder).toHaveBeenCalledWith("u1", "p1");
    expect(setPagePinned).not.toHaveBeenCalled();
  });

  it("pins for a project editor who is not shut out", async () => {
    vi.mocked(lockedOutByLimitedFolder).mockResolvedValue(false);
    expect(await runManagePage("u1", { action: "pin", pageId: "p1", pinned: true })).toEqual({ ok: true });
    expect(setPagePinned).toHaveBeenCalledWith(expect.objectContaining({ pageId: "p1", pinned: true, actorId: "u1" }));
  });
});
