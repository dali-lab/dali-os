import type { Route } from "./+types/api.doctags.apply";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { setDocTag } from "~/drive/lib/doc-tags.server";

const ApplySchema = z.object({
  targetType: z.enum(["doc", "file"]),
  targetId: z.string().min(1),
  tagId: z.string().min(1),
  op: z.enum(["add", "remove"]),
});

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  if (!(await isCore(auth.user.sub))) {
    return forbidden(request);
  }

  const body = await parseJson(request, ApplySchema);
  if (body instanceof Response) return withCors(request, body);
  const { targetType, targetId, tagId, op } = body;

  const tag = await prisma.docTag.findUnique({ where: { id: tagId }, select: { id: true } });
  if (!tag) return withCors(request, Response.json({ error: "Tag not found" }, { status: 404 }));

  if (targetType === "doc") {
    const page = await prisma.page.findUnique({
      where: { id: targetId },
      select: { workspaceType: true, archivedAt: true },
    });
    if (
      !page ||
      (page.workspaceType !== "Project" && page.workspaceType !== "Lab" && page.workspaceType !== "Core") ||
      page.archivedAt !== null
    ) {
      return withCors(request, Response.json({ error: "Document not found" }, { status: 404 }));
    }
    await setDocTag({ targetType, targetId, tagId, op, actorId: auth.user.sub, request });
    return withCors(request, Response.json({ ok: true }));
  }

  // targetType === "file"
  const file = await prisma.projectFile.findUnique({
    where: { id: targetId },
    select: { archivedAt: true },
  });
  if (!file || file.archivedAt !== null) {
    return withCors(request, Response.json({ error: "File not found" }, { status: 404 }));
  }
  await setDocTag({ targetType, targetId, tagId, op, actorId: auth.user.sub, request });
  return withCors(request, Response.json({ ok: true }));
}
