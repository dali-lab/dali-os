import type { Route } from "./+types/api.rubrics";
import { requireAuth, forbidden } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { createRubric } from "~/hiring/lib/rubrics.server";
import { editableFolderInRoot, ensureHiringFolder } from "~/drive/lib/drive-roots.server";

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const userId = auth.user.sub;
  if (!(await isCore(userId, request))) return forbidden(request);

  const formData = await request.formData();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return Response.json({ error: "Enter a name" }, { status: 400 });

  const requestedFolder = (formData.get("folderPageId") as string | null) || null;
  const folderPageId =
    (await editableFolderInRoot(userId, requestedFolder, "hiring", request)) ?? (await ensureHiringFolder(userId));

  const rubric = await createRubric({ name, folderPageId, actorId: userId, request });
  return Response.json({ ok: true, rubricId: rubric.id });
}
