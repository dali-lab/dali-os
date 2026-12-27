import { prisma } from "~/lib/db.server";
import { updatePage } from "~/drive/lib/page-update.server";
import { setPagePinned } from "~/drive/lib/page-pin.server";
import { isLabMember } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { canEditProject } from "~/mcp/tools/access";
import { requireForAction } from "~/mcp/registry";
import { isHttpError } from "~/lib/http-error";
import { duplicatePage } from "~/drive/lib/page-copy.server";
import { setFavorite } from "~/lib/user-pages.server";
import { moveItem } from "~/drive/lib/drive-items.server";
import { lockedOutByLimitedFolder } from "~/drive/lib/item-access.server";
import { targetFromBody } from "~/drive/lib/drive-move-target";
import { runUpdatePage } from "~/mcp/tools/update-page";
import type { McpCtx, McpTool } from "~/mcp/registry";

export const MANAGE_PAGE_TOOL_DEF = {
  name: "manage_page",
  description:
    "Manage a page: update (rename or set the icon of any doc, note, notebook or folder you can edit), pin (pin or unpin a project or lab page), move/reorder, duplicate, favorite/unfavorite, set_template (toggle template status) or typography (display settings). Rename and icon follow the page's own edit access; pin needs project edit access or lab membership; move needs manage access; duplicate needs view access and puts the copy beside the original, or in your My Drive (inMyDrive: true) if you can't add there; set_template needs edit access; favorite needs view access; typography needs edit access on a FreeForm page. Trash and restore with manage_drive_trash; share and set partner or public visibility with share_page.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["update", "pin", "move", "duplicate", "favorite", "set_template", "typography"],
      },
      pageId: { type: "string", minLength: 1, description: "Required for all actions." },
      // update
      title: { type: "string", minLength: 1, maxLength: 200, description: "For 'update': new title." },
      iconEmoji: { type: "string", maxLength: 8, description: "For 'update': empty string clears the icon." },
      // pin
      pinned: { type: "boolean", description: "For 'pin': true to pin, false to unpin." },
      // move
      parentPageId: {
        type: ["string", "null"],
        description: "For 'move': target parent folder id, or null for top-level.",
      },
      beforeId: { type: "string", description: "For 'move': place before this sibling's id." },
      workspaceType: {
        type: "string",
        enum: ["Lab", "Core", "Project"],
        description: "For 'move' cross-workspace: destination workspace type. Core is for Core members only.",
      },
      workspaceId: {
        type: "string",
        description: "For 'move' to a project: the project id.",
      },
      // favorite
      favorited: { type: "boolean", description: "For 'favorite': true to add, false to remove." },
      // set_template
      isTemplate: { type: "boolean", description: "For 'set_template'." },
      // typography
      font: {
        type: "string",
        enum: ["default", "serif", "mono"],
        description: "For 'typography': page font family.",
      },
      smallText: { type: "boolean", description: "For 'typography': reduce text size." },
      fullWidth: { type: "boolean", description: "For 'typography': expand to full container width." },
      nestingGuides: { type: "boolean", description: "For 'typography': show nesting indentation guides." },
    },
    required: ["action", "pageId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

export class ManagePageError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ManagePageError";
  }
}

const ACTION_REQUIRED: Record<string, string[]> = {
  update: [],
  pin: ["pinned"],
  move: [],
  duplicate: [],
  favorite: ["favorited"],
  set_template: ["isTemplate"],
  typography: ["font", "smallText", "fullWidth"],
};

type ManagePageInput = {
  action: "update" | "pin" | "move" | "duplicate" | "favorite" | "set_template" | "typography";
  pageId: string;
  title?: string;
  iconEmoji?: string;
  pinned?: boolean;
  parentPageId?: string | null;
  beforeId?: string;
  workspaceType?: "Lab" | "Core" | "Project";
  workspaceId?: string;
  favorited?: boolean;
  isTemplate?: boolean;
  font?: "default" | "serif" | "mono";
  smallText?: boolean;
  fullWidth?: boolean;
  nestingGuides?: boolean;
};

export async function runManagePage(callerId: string, input: ManagePageInput) {
  requireForAction(input.action, input as Record<string, unknown>, ACTION_REQUIRED);

  if (input.action === "update") {
    const { pageId, title, iconEmoji } = input;
    return runUpdatePage(callerId, { pageId, title, iconEmoji });
  }

  if (input.action === "duplicate") {
    try {
      return await duplicatePage({ sourcePageId: input.pageId, createdById: callerId });
    } catch (err) {
      if (isHttpError(err)) throw new ManagePageError(err.message, err.status);
      console.error("Couldn't duplicate a page", err);
      throw new ManagePageError("Couldn't duplicate", 500);
    }
  }

  if (input.action === "favorite") {
    const access = await getPageAccess(callerId, input.pageId);
    if (!access.canView) throw new ManagePageError("Document not found", 404);
    await setFavorite(callerId, input.pageId, input.favorited!);
    return { ok: true, favorited: input.favorited };
  }

  if (input.action === "set_template") {
    const page = await prisma.page.findUnique({
      where: { id: input.pageId },
      select: { id: true, workspaceType: true, workspaceId: true, archivedAt: true, kind: true },
    });
    if (!page || page.archivedAt !== null) throw new ManagePageError("Page not found", 404);
    if (page.kind !== "FreeForm") throw new ManagePageError("Only FreeForm pages can be templates", 400);
    const access = await getPageAccess(callerId, {
      id: page.id,
      workspaceType: page.workspaceType,
      workspaceId: page.workspaceId,
      archivedAt: page.archivedAt,
    });
    if (!access.canEdit) throw new ManagePageError("Permission denied", 403);
    await updatePage({ pageId: input.pageId, data: { isTemplate: input.isTemplate! }, actorId: callerId });
    return { ok: true };
  }

  if (input.action === "typography") {
    const page = await prisma.page.findUnique({
      where: { id: input.pageId },
      select: { id: true, workspaceType: true, workspaceId: true, archivedAt: true, kind: true },
    });
    if (!page || page.archivedAt !== null) throw new ManagePageError("Page not found", 404);
    if (page.kind !== "FreeForm") {
      throw new ManagePageError("Only FreeForm pages have typography settings", 400);
    }
    const access = await getPageAccess(callerId, {
      id: page.id,
      workspaceType: page.workspaceType,
      workspaceId: page.workspaceId,
      archivedAt: page.archivedAt,
    });
    if (!access.canEdit) throw new ManagePageError("Permission denied", 403);
    await updatePage({
      pageId: input.pageId,
      data: {
        typography: {
          font: input.font!,
          smallText: input.smallText!,
          fullWidth: input.fullWidth!,
          nestingGuides: input.nestingGuides ?? false,
        },
      },
      actorId: callerId,
    });
    return { ok: true };
  }

  if (input.action === "pin") {
    const page = await prisma.page.findUnique({
      where: { id: input.pageId },
      select: { id: true, workspaceType: true, workspaceId: true, archivedAt: true },
    });
    if (
      !page ||
      (page.workspaceType !== "Project" && page.workspaceType !== "Lab" && page.workspaceType !== "Core") ||
      (page.workspaceType === "Project" && !page.workspaceId) ||
      page.archivedAt !== null
    ) {
      throw new ManagePageError("Document not found", 404);
    }
    if (page.workspaceType === "Lab" || page.workspaceType === "Core") {
      if (!(await isLabMember(callerId))) throw new ManagePageError("Forbidden", 403);
    } else {
      if (!(await canEditProject(callerId, page.workspaceId!))) throw new ManagePageError("Forbidden", 403);
    }
    if (await lockedOutByLimitedFolder(callerId, page.id)) throw new ManagePageError("Forbidden", 403);
    await setPagePinned({
      pageId: input.pageId,
      pinned: !!input.pinned,
      actorId: callerId,
      workspaceType: page.workspaceType,
      workspaceId: page.workspaceId,
    });
    return { ok: true };
  }

  const target = targetFromBody({
    parentPageId: input.parentPageId ?? null,
    beforeId: input.beforeId ?? null,
    ...(input.workspaceType
      ? { workspaceType: input.workspaceType, workspaceId: input.workspaceType === "Lab" || input.workspaceType === "Core" ? null : (input.workspaceId ?? null) }
      : {}),
  });
  if (target instanceof Response) {
    const body = (await target.json().catch(() => ({}))) as { error?: string };
    throw new ManagePageError(body.error ?? "Couldn't move this document", target.status);
  }
  const result = await moveItem({ item: { type: "page", id: input.pageId }, userId: callerId, via: "mcp", target });
  if (result.ok) return { ok: true, clearedReceivers: result.clearedReceivers };
  if ("response" in result) {
    const body = (await result.response.json().catch(() => ({}))) as { error?: string };
    throw new ManagePageError(body.error ?? "Couldn't move this document", result.response.status);
  }
  throw new ManagePageError(result.error, result.status);
}

export const MANAGE_PAGE: McpTool = {
  def: MANAGE_PAGE_TOOL_DEF,
  run: (ctx: McpCtx, args) =>
    runManagePage(ctx.user.id, args as unknown as ManagePageInput),
};
