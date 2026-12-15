import type { Route } from "./+types/api.drive.copy";
import { z } from "zod";
import { requireLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { copyItem, failureResponse } from "~/drive/lib/drive-items.server";

const BodySchema = z.object({
  item: z.object({ type: z.enum(["page", "file"]), id: z.string().min(1) }),
  target: z.object({
    folderId: z.string().min(1).nullable(),
    drive: z
      .object({
        workspaceType: z.enum(["Member", "Lab", "Core", "Project", "EducationOffering"]),
        workspaceId: z.string().min(1).nullable(),
      })
      .nullable()
      .optional(),
  }),
});

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return withCors(request, gate.response);

  const body = await parseJson(request, BodySchema);
  if (body instanceof Response) return withCors(request, body);

  const copied = await copyItem({ item: body.item, userId: gate.auth.user.sub, request, target: body.target });
  if (!copied.ok) return withCors(request, failureResponse(copied));
  return withCors(request, Response.json(copied));
}
