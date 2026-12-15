import type { Route } from "./+types/api.forms.responses.$submissionId.edit";
import { z } from "zod";
import { requireAuth } from "~/lib/auth";
import { parseJson } from "~/lib/validate";
import { loadResponseEditor, saveResponseEdit } from "~/forms/lib/response-edit.server";

const SaveSchema = z.object({
  baseUpdatedAt: z.string().min(1),
  changes: z.record(z.string(), z.unknown()),
});

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const result = await loadResponseEditor({ submissionId: params.submissionId, userId: auth.user.sub, request });
  if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(result);
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const body = await parseJson(request, SaveSchema);
  if (body instanceof Response) return body;
  const result = await saveResponseEdit({
    submissionId: params.submissionId,
    userId: auth.user.sub,
    changes: body.changes,
    baseUpdatedAt: body.baseUpdatedAt,
    request,
  });
  if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(result);
}
