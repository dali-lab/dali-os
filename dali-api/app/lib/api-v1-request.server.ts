import { principalRateKey, type ToolCaller } from "~/mcp/dispatch.server";
import { authenticateApiKey } from "~/lib/api-key-auth.server";
import { asApiError } from "~/lib/api-v1.server";
import { checkRateLimit } from "~/lib/rate-limit";

export const API_RATE_LIMIT = { max: 120, windowMs: 60_000 };
export const API_BODY_LIMIT_BYTES = 13 * 1024 * 1024;

export type ApiV1Auth = { ok: true; caller: ToolCaller } | { ok: false; response: Response };

export async function authenticateApiV1(request: Request): Promise<ApiV1Auth> {
  const auth = await authenticateApiKey(request, { surface: "tools" });
  if (!auth.ok) return auth;
  const caller: ToolCaller = {
    user: auth.user,
    scopes: auth.scopes,
    request,
    origin: "api",
    clientId: "api",
    clientName: auth.keyName,
    principal: { kind: "apiKey", id: auth.keyId, servicePolicy: auth.serviceAccount?.policy ?? null },
  };
  const limited = checkRateLimit(request, API_RATE_LIMIT, principalRateKey(caller.principal));
  if (limited) return { ok: false, response: await asApiError(limited) };
  return { ok: true, caller };
}
