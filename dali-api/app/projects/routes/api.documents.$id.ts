import type { Route } from "./+types/api.documents.$id";
import type { AuthSuccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { updatePage } from "~/drive/lib/page-update.server";
import { requireProjectEditAccess, requireLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { errorResponse } from "~/lib/http-error.server";
import { notebookErrorResponse } from "~/calendar/lib/notebooks.server";
import { trashItem, failureResponse } from "~/drive/lib/drive-items.server";
import { lockedOutByLimitedFolder } from "~/drive/lib/item-access.server";
import {
  PageRenameError,
  canEditPageMetadata,
  isRenamableWorkspace,
  resolveRenameTitle,
} from "~/drive/lib/page-rename.server";

type Body = { title?: string; iconEmoji?: string | null; coverImageUrl?: string | null };

function isNullableString(v: unknown): v is string | null {
  return v === null || typeof v === "string";
}

function isBody(x: unknown): x is Body {
  if (!x || typeof x !== "object") return false;
  const b = x as Record<string, unknown>;
  const okTitle = b.title === undefined || typeof b.title === "string";
  const okIcon = b.iconEmoji === undefined || isNullableString(b.iconEmoji);
  const okCover = b.coverImageUrl === undefined || isNullableString(b.coverImageUrl);
  const hasOne =
    b.title !== undefined || b.iconEmoji !== undefined || b.coverImageUrl !== undefined;
  return okTitle && okIcon && okCover && hasOne;
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST" && request.method !== "DELETE") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const pageId = params.id!;
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { id: true, workspaceType: true, workspaceId: true, parentPageId: true, kind: true, folderType: true },
  });
  if (!page || !isRenamableWorkspace(page)) {
    return withCors(request, Response.json({ error: "Document not found" }, { status: 404 }));
  }
  let auth: AuthSuccess;
  if (page.workspaceType !== "Project") {
    const gate = await requireLabMemberSession(request);
    if (!gate.ok) return withCors(request, gate.response);
    auth = gate.auth;
    const allowed = request.method === "DELETE" || (await canEditPageMetadata(auth.user.sub, page, request));
    if (!allowed) {
      return withCors(request, Response.json({ error: "Document not found" }, { status: 404 }));
    }
  } else {
    const gate = await requireProjectEditAccess(request, page.workspaceId!);
    if (!gate.ok) return gate.response;
    auth = gate.auth;
    if (await lockedOutByLimitedFolder(auth.user.sub, pageId, request)) {
      return withCors(request, Response.json({ error: "Forbidden" }, { status: 403 }));
    }
  }

  if (request.method === "DELETE") {
    const trashed = await trashItem({
      item: { type: "page", id: pageId },
      userId: auth.user.sub,
      request,
      onlyIfEmpty: new URL(request.url).searchParams.get("ifEmpty") === "1",
    });
    if (!trashed.ok) return withCors(request, failureResponse(trashed));
    return withCors(request, Response.json({ ok: true, archivedDescendants: trashed.archivedDescendants }));
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  if (!isBody(body)) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }

  const data: {
    title?: string;
    iconEmoji?: string | null;
    coverImageUrl?: string | null;
    lastEditedById: string;
  } = { lastEditedById: auth.user.sub };

  if (body.title !== undefined) {
    try {
      data.title = await resolveRenameTitle(page, body.title, auth.user.sub, request);
    } catch (err) {
      if (err instanceof PageRenameError) {
        return errorResponse(err, request);
      }
      return withCors(request, notebookErrorResponse(err));
    }
  }
  if (body.iconEmoji !== undefined) {
    const icon = typeof body.iconEmoji === "string" ? body.iconEmoji.trim() : "";
    data.iconEmoji = icon || null;
  }
  if (body.coverImageUrl !== undefined) {
    const cover = typeof body.coverImageUrl === "string" ? body.coverImageUrl.trim() : "";
    data.coverImageUrl = cover || null;
  }

  await updatePage({ pageId, data, actorId: auth.user.sub, request });
  return withCors(request, Response.json({ ok: true }));
}
