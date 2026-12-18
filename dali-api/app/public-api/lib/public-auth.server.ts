import { authenticateApiKey } from "~/lib/api-key-auth.server";
import { publicRouteOf, recordApiKeyUsage } from "~/lib/api-key-usage.server";

// Returns null when the caller holds a valid public_site key, or the 401 Response to return.
export async function requirePublicKey(request: Request): Promise<Response | null> {
  const auth = await authenticateApiKey(request, { surface: "public" });
  if (!auth.ok) return auth.response;
  recordApiKeyUsage(auth.keyId, publicRouteOf(request.url)).catch(() => {});
  return null;
}
