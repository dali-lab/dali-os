import { APIError, getSessionFromCtx } from "better-auth/api";
import { findBearerSession } from "~/lib/betterauth-oauth-guard.server";

const ADMIN_PLUGIN_PREFIX = "/admin/";
const ALLOWED_WHILE_IMPERSONATING = new Set(["/get-session", "/sign-out"]);

// The admin plugin authorizes on User.role, not AdminMembership, so its
// endpoints are only ever called server-side (auth.api.*, which carries no request).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function rejectAdminPluginRequest(ctx: any): void {
  if (ctx?.request && String(ctx?.path ?? "").startsWith(ADMIN_PLUGIN_PREFIX)) {
    throw new APIError("NOT_FOUND");
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function rejectImpersonatedAuthRequest(ctx: any): Promise<void> {
  if (!ctx?.request || ALLOWED_WHILE_IMPERSONATING.has(String(ctx?.path ?? ""))) return;
  const headers: Headers | undefined = ctx.request.headers;
  if (!headers) return;
  const refuse = () => new APIError("FORBIDDEN", { message: "Impersonation is read-only" });
  if ((await findBearerSession(headers))?.impersonatedBy) throw refuse();
  if (!headers.get("cookie")) return;
  const session = await getSessionFromCtx(ctx);
  if (session?.session?.impersonatedBy) throw refuse();
}
