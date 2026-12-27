import { requireAuth, forbidden, type AuthSuccess } from "~/lib/auth";
import { getEmsSource } from "./registry.server";
import type { EmsBookingSource } from "./sources/types";

export async function requireEmsSource(
  request: Request,
  kind: string | undefined,
): Promise<{ ok: true; auth: AuthSuccess; source: EmsBookingSource } | { ok: false; response: Response }> {
  const auth = await requireAuth(request);
  if (!auth.ok) return { ok: false, response: auth.response };
  const source = getEmsSource(kind);
  if (!source) return { ok: false, response: Response.json({ error: "Unknown booking source" }, { status: 404 }) };
  if (!(await source.canUse(auth.user.sub, request))) return { ok: false, response: forbidden(request) };
  return { ok: true, auth, source };
}
