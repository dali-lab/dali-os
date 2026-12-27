import type { Route } from "./+types/api.v1.tools.$name";
import { apiError, asApiError } from "~/lib/api-v1.server";
import { API_BODY_LIMIT_BYTES, authenticateApiV1 } from "~/lib/api-v1-request.server";
import { safeJson } from "~/lib/safe-json";
import { dispatchTool } from "~/mcp/dispatch.server";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return apiError(405, "Use POST to call a tool.", { Allow: "POST" });
  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;

  const body = await safeJson<unknown>(request, API_BODY_LIMIT_BYTES, { emptyBody: {} });
  if (body instanceof Response) return asApiError(body);
  if (!isObject(body)) return apiError(400, "The request body must be a JSON object.");

  const result = await dispatchTool(params.name, body, auth.caller);
  if (result.ok) return Response.json({ result: result.payload ?? null });
  return apiError(result.status, result.status === 500 ? "Tool execution failed" : result.message);
}

export async function loader() {
  return apiError(405, "Use POST to call a tool.", { Allow: "POST" });
}
