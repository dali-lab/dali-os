// GET  /api/drive/trash        — what the viewer can put back (drive-trash.server.ts)
// POST /api/drive/trash        — intent=archive-form: soft-archive a form
//                                intent=restore: bring back an item with what was trashed with it
//                                intent=purge:   permanently delete one item
//                                intent=empty:   permanently delete everything the viewer can, optionally in one drive

import { trashItem, failureResponse } from "~/drive/lib/drive-items.server";
import type { Route } from "./+types/api.drive.trash";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { logAuditEvent } from "~/lib/audit";
import { emptyTrash, listTrash, purgeTrashed, restoreTrashed, type TrashItemType } from "~/drive/lib/drive-trash.server";
import { trashRetentionDays } from "~/jobs/drive-trash-purge.server";

async function pageTitle(id: string): Promise<string | null> {
  const page = await prisma.page.findUnique({ where: { id }, select: { title: true } });
  return page?.title ?? null;
}

const ITEM_TYPES = ["form", "file", "doc", "folder"];

// ── GET: list trashed items ───────────────────────────────────────────────────

export async function loader({ request }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  const params = new URL(request.url).searchParams;
  const [listed, retentionDays] = await Promise.all([
    listTrash({
      userId: auth.user.sub,
      request,
      drive: params.get("drive"),
      cursor: params.get("cursor"),
    }),
    trashRetentionDays(),
  ]);
  return withCors(request, Response.json({ ...listed, retentionDays }));
}

// ── POST: archive-form / restore / purge / empty ──────────────────────────────

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  const userId = auth.user.sub;

  const fd = await request.formData();
  const intent = fd.get("intent") as string;
  const type = fd.get("type") as string;
  const id = fd.get("id") as string;

  if (intent === "empty") {
    const emptied = await emptyTrash({ userId, request, drive: (fd.get("drive") as string | null) || null });
    return withCors(request, Response.json({ ok: true, ...emptied }));
  }

  if (!intent || !id) {
    return withCors(request, Response.json({ error: "Missing intent or id" }, { status: 400 }));
  }

  if (intent === "archive-form") {
    const trashed = await trashItem({ item: { type: "form", id }, userId, request });
    if (!trashed.ok) return withCors(request, failureResponse(trashed));
    if (!trashed.alreadyInTrash) {
      await logAuditEvent({
        action: "drive.trash.archive-form",
        userId,
        targetId: id,
        metadata: { type: "form", title: await pageTitle(id) },
        request,
      });
    }
    return withCors(request, Response.json({ ok: true }));
  }

  if (intent === "restore" || intent === "purge") {
    if (!type) return withCors(request, Response.json({ error: "Missing type" }, { status: 400 }));
    if (!ITEM_TYPES.includes(type)) return withCors(request, Response.json({ error: "Unknown type" }, { status: 400 }));

    if (intent === "restore") {
      const restored = await restoreTrashed({ userId, request, type: type as TrashItemType, id });
      if (!restored.ok) return withCors(request, failureResponse(restored));
      if (type === "form") {
        await logAuditEvent({
          action: "drive.trash.restore",
          userId,
          targetId: id,
          metadata: { type, title: await pageTitle(id) },
          request,
        });
      }
      return withCors(
        request,
        Response.json({ ok: true, restoredFolders: restored.restoredFolders, rehomedTo: restored.rehomedTo }),
      );
    }

    const purged = await purgeTrashed({ userId, request, type: type as TrashItemType, id });
    if (!purged.ok) return withCors(request, Response.json({ error: purged.error }, { status: purged.status }));
    return withCors(request, Response.json({ ok: true, items: purged.items }));
  }

  return withCors(request, Response.json({ error: "Unknown intent" }, { status: 400 }));
}
