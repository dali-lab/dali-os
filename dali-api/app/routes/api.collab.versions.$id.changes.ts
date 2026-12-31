import type { Route } from "./+types/api.collab.versions.$id.changes";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { authorizeCollabDoc } from "~/lib/collabAuth.server";
import { versionChanges } from "~/collab/version-changes.server";

// GET /api/collab/versions/{id}/changes?with=previous|current
export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const against = new URL(request.url).searchParams.get("with") ?? "previous";
  if (against !== "previous" && against !== "current") {
    return Response.json({ error: "with must be previous or current" }, { status: 400 });
  }

  const version = await prisma.collabDocumentVersion.findUnique({
    where: { id: params.id },
    select: { id: true, name: true, createdAt: true, plainText: true, state: true },
  });
  if (!version) return Response.json({ error: "Not found" }, { status: 404 });

  const { allowed } = await authorizeCollabDoc(auth.user.sub, version.name);
  if (!allowed) return forbidden(request);

  return Response.json(await versionChanges(version, against));
}
