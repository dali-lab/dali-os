import type { Route } from "./+types/api.v1.events";
import { apiError } from "~/lib/api-v1.server";
import { authenticateApiV1 } from "~/lib/api-v1-request.server";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { EventsInputError, listEvents } from "~/lib/events/list.server";
import { keyAllowsTool } from "~/mcp/tool-policy";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await authenticateApiV1(request);
  if (!auth.ok) return auth.response;
  const { caller } = auth;
  if (caller.principal.kind === "apiKey" && !keyAllowsTool("list_events", caller.principal.servicePolicy)) {
    return apiError(403, "This key can't read events.");
  }

  const params = new URL(request.url).searchParams;
  const after = params.get("after") ?? undefined;
  const typesParam = params.get("types");
  const types = typesParam ? typesParam.split(",").map((t) => t.trim()).filter(Boolean) : undefined;
  const limitParam = params.get("limit");
  try {
    return Response.json(
      await runWithoutElevatedRoles(() =>
        listEvents({
          viewer: { userId: caller.user.id },
          after,
          types,
          limit: limitParam === null ? undefined : Number(limitParam),
          request,
        }),
      ),
    );
  } catch (err) {
    if (err instanceof EventsInputError) return apiError(400, err.message);
    throw err;
  }
}

export async function action() {
  return apiError(405, "Use GET to read events.", { Allow: "GET" });
}
