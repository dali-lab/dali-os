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

// An OAuth client's token is an MCP credential, so no BetterAuth endpoint serves it over HTTP.
// This hook runs before the bearer plugin turns the header into a cookie, so the header is read here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function rejectOAuthGrantAuthRequest(ctx: any): Promise<void> {
  if (!ctx?.request) return;
  const headers: Headers | undefined = ctx.request.headers;
  if (!headers) return;
  const tokens = bearerTokenCandidates(headers);
  if (tokens.length > 0) {
    const row = await prisma.authSession.findFirst({
      where: { token: { in: tokens }, grantId: { not: null } },
      select: { id: true },
    });
    if (row) throw new APIError("UNAUTHORIZED");
  }
  if (!headers.get("cookie")) return;
  const session = await getSessionFromCtx(ctx);
  if (session?.session?.grantId) throw new APIError("UNAUTHORIZED");
}
