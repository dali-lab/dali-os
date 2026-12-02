import type { Route } from "./+types/api.alumni-outreach";
import { gateAlumniOutreach } from "~/alumni/lib/access.server";
import { handleOutreachAction } from "~/alumni/lib/outreach-actions.server";

export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const gate = await gateAlumniOutreach(request);
  if (!gate.ok) {
    return Response.json({ error: gate.kind === "login" ? "Sign in required" : "Forbidden" }, { status: gate.kind === "login" ? 401 : 403 });
  }
  const body = await request.json().catch(() => null);
  const result = await handleOutreachAction(body, { userId: gate.userId }, request);
  return Response.json(result.body, { status: result.status });
}
