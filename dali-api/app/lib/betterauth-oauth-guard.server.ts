import { APIError, getSessionFromCtx } from "better-auth/api";
import { prisma } from "~/lib/db.server";

const BEARER = "bearer ";

function bearerTokenCandidates(headers: Headers): string[] {
  const header = headers.get("authorization") ?? "";
  if (header.slice(0, BEARER.length).toLowerCase() !== BEARER) return [];
  const raw = header.slice(BEARER.length).trim();
  if (!raw) return [];
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  return [...new Set([raw, decoded, decoded.split(".")[0]])];
}

// hooks.before runs before the bearer plugin turns the header into a cookie, so a session presented
// only as a bearer is looked up here.
export async function findBearerSession(
  headers: Headers,
): Promise<{ grantId: string | null; impersonatedBy: string | null } | null> {
  const tokens = bearerTokenCandidates(headers);
  if (tokens.length === 0) return null;
  return prisma.authSession.findFirst({
    where: { token: { in: tokens } },
    select: { grantId: true, impersonatedBy: true },
  });
}

// An OAuth client's token is an MCP credential, so no BetterAuth endpoint serves it over HTTP.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function rejectOAuthGrantAuthRequest(ctx: any): Promise<void> {
  if (!ctx?.request) return;
  const headers: Headers | undefined = ctx.request.headers;
  if (!headers) return;
  if ((await findBearerSession(headers))?.grantId) throw new APIError("UNAUTHORIZED");
  if (!headers.get("cookie")) return;
  const session = await getSessionFromCtx(ctx);
  if (session?.session?.grantId) throw new APIError("UNAUTHORIZED");
}
