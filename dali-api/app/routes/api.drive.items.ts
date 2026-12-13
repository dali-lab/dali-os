import type { Route } from "./+types/api.drive.items";
import { z } from "zod";
import { requireLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { renameItem, trashItem, failureResponse } from "~/drive/lib/drive-items.server";

const Item = z.object({ type: z.enum(["page", "file", "form"]), id: z.string().min(1) });

const BodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), item: Item, title: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("trash"), item: Item }),
]);

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return withCors(request, gate.response);
  const userId = gate.auth.user.sub;

  const body = await parseJson(request, BodySchema);
  if (body instanceof Response) return withCors(request, body);

  if (body.action === "rename") {
    const renamed = await renameItem({ item: body.item, userId, request, title: body.title });
    if (!renamed.ok) return withCors(request, failureResponse(renamed));
    return withCors(request, Response.json({ ok: true, title: renamed.title }));
  }
  const trashed = await trashItem({ item: body.item, userId, request });
  if (!trashed.ok) return withCors(request, failureResponse(trashed));
  return withCors(
    request,
    Response.json({ ok: true, archivedDescendants: trashed.archivedDescendants, archivedFiles: trashed.archivedFiles }),
  );
}
