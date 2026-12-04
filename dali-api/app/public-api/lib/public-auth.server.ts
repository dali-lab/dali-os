import { authenticateApiKey } from "~/lib/api-key-auth.server";

// Returns null when the caller holds a valid public_site key, or the 401 Response to return.
export async function requirePublicKey(request: Request): Promise<Response | null> {
  const auth = await authenticateApiKey(request, { surface: "public" });
  return auth.ok ? null : auth.response;
}
