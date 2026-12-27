import type { Route } from "./+types/api.v1.tools";
import { apiError } from "~/lib/api-v1.server";
import { authenticateApiV1 } from "~/lib/api-v1-request.server";
import { visibleToolDefs } from "~/mcp/dispatch.server";
import { toolAnnotations } from "~/mcp/tool-policy";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;
  const defs = await visibleToolDefs(auth.caller);
  return Response.json({
    tools: defs.map((d) => ({
      name: d.name,
      description: d.description,
      inputSchema: d.inputSchema,
      annotations: toolAnnotations(d),
    })),
  });
}

export async function action() {
  return apiError(405, "Use GET to list tools.", { Allow: "GET" });
}
