import { HttpError } from "~/lib/http-error";
import type { PageKind, WorkspaceType } from "~/generated/prisma/client";
import { pageCapabilities } from "~/drive/lib/item-access.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { loadManageableNotebook } from "~/drive/lib/notebook-access.server";

export type RenamablePage = {
  id: string;
  workspaceType: WorkspaceType;
  workspaceId: string | null;
  parentPageId: string | null;
  kind: PageKind;
};

export class PageRenameError extends HttpError {
  constructor(message: string, status: number) {
    super(status, message);
    this.name = "PageRenameError";
  }
}

export function isRenamableWorkspace(page: Pick<RenamablePage, "workspaceType" | "workspaceId">): boolean {
  if (page.workspaceType === "Lab" || page.workspaceType === "Core") return !page.workspaceId;
  if (page.workspaceType === "Project" || page.workspaceType === "EducationOffering" || page.workspaceType === "Member") {
    return !!page.workspaceId;
  }
  return false;
}

export async function canEditPageMetadata(
  actorId: string,
  page: Pick<RenamablePage, "id" | "workspaceType" | "workspaceId">,
  request?: Request,
): Promise<boolean> {
  if (!isRenamableWorkspace(page)) return false;
  return (await pageCapabilities(actorId, page, request)).edit;
}

export async function resolveRenameTitle(
  page: RenamablePage,
  rawTitle: string,
  actorId: string,
  request?: Request,
): Promise<string> {
  const title = rawTitle.trim();
  if (!title) throw new PageRenameError("Title is required", 400);
  if (page.kind === "Notebook") await loadManageableNotebook(page.id, actorId, request);
  return uniqueTitle({
    workspaceType: page.workspaceType,
    workspaceId: page.workspaceId,
    parentPageId: page.parentPageId,
    kind: page.kind,
    title,
    excludeId: page.id,
  });
}
