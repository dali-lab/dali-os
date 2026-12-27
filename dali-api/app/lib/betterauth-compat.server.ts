// BetterAuth-substrate replacement for the session bits of ~/lib/auth.ts.
// Created in Phase 0 and NOT yet wired into routes. The type-derivation is
// identity/relationship-based and unchanged by the 3-way-door model: account
// type comes from which door the user used (member/dartmouth/partner), not
// from auto-classification of email domains.

import { auth } from "~/lib/betterauth.server";
import { cachedForRequest } from "~/lib/request-cache";
import { holdRefreshedSessionCookies } from "~/lib/session-cookie-refresh.server";

import type { AuthType } from "~/lib/auth";

export type AuthUser = {
  sub: string;
  email: string;
  type: AuthType;
  firstName?: string;
  lastName?: string;
};

// Derive the member/dartmouth/partner type. Extends today's deriveAuthType
// (~/lib/auth.ts) with one addition: a verified `dartmouthEmail` also counts as
// the "dartmouth" signal. The legacy CAS path always set netId alongside
// dartmouthEmail, so this is a no-op for existing users — but a NEW Dartmouth-
// door user whose netID lookup hasn't resolved yet (a miss, filled later at
// hiring) still types as "dartmouth" via the @dartmouth.edu address they
// verified, instead of falling through to "partner".
function deriveType(
  daliEmail: string | null | undefined,
  netId: string | null | undefined,
  dartmouthEmail: string | null | undefined,
): AuthType {
  if (daliEmail) return "member";
  if (netId || dartmouthEmail) return "dartmouth";
  return "partner";
}

// BetterAuth's TypeScript definitions for additionalFields are incomplete —
// the runtime session.user object carries the fields declared in
// betterauth.server.ts (daliEmail, netId, dartmouthEmail, personalEmail,
// firstName, lastName) but the generated type does not reflect them yet. This
// narrow shape reads only those fields; it can be removed once typings improve.
type BetterAuthSessionUser = {
  id: string;
  email?: string | null;
  daliEmail?: string | null;
  netId?: string | null;
  dartmouthEmail?: string | null;
  personalEmail?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  isService?: boolean | null;
};

// Map a BetterAuth session user to today's AuthUser shape. During the backfill
// window the canonical `email` column may be null for some rows, so fall back
// through the identity-specific addresses in precedence order.
function toAuthUser(user: BetterAuthSessionUser): AuthUser {
  const email =
    (user.email || user.daliEmail || user.dartmouthEmail || user.personalEmail) ?? "";
  return {
    sub: user.id,
    email,
    type: deriveType(user.daliEmail, user.netId, user.dartmouthEmail),
    firstName: user.firstName ?? undefined,
    lastName: user.lastName ?? undefined,
  };
}

// A session issued to an OAuth client carries its grant. It is an MCP credential: only
// authenticateMcpRequest accepts it, so its scopes are always enforced.
export function isOAuthGrantSession(session: unknown): boolean {
  const grantId = (session as { grantId?: unknown } | null | undefined)?.grantId;
  return typeof grantId === "string" && grantId !== "";
}

async function getWebSession(headers: Headers) {
  const session = await auth.api.getSession({ headers });
  return session && !isOAuthGrantSession(session.session) ? session : null;
}

function getRequestSession(request: Request) {
  return cachedForRequest(request, "betterAuthSession", async () => {
    const { headers, response } = await auth.api.getSession({ headers: request.headers, returnHeaders: true });
    if (!response || isOAuthGrantSession(response.session)) return null;
    holdRefreshedSessionCookies(request, headers);
    return response;
  });
}

// Read a BetterAuth session for the incoming request and map it to AuthUser.
// Returns null when there is no valid session.
export async function getBetterAuthUser(request: Request): Promise<AuthUser | null> {
  const session = await getRequestSession(request);
  if (!session || (session.user as BetterAuthSessionUser).isService) return null;
  return toAuthUser(session.user as BetterAuthSessionUser);
}

// Coexistence entry point used by requireAuth (~/lib/auth.ts): returns both the
// AuthUser AND the BetterAuth session id (used where the legacy AuthSuccess
// exposed a hashed session id — the active-sessions UI, an analytics rate-limit
// key, layout telemetry). Returns null when there is no valid BetterAuth session.
export async function resolveBetterAuthAuth(
  request: Request,
): Promise<{ user: AuthUser; sessionId: string; impersonatedBy?: string } | null> {
  const session = await getRequestSession(request);
  if (!session || (session.user as BetterAuthSessionUser).isService) return null;
  // The BetterAuth admin plugin stamps `impersonatedBy` (the acting admin's id)
  // on a "log in as" session; the generated session type doesn't expose it.
  const impersonatedBy = (
    session.session as { impersonatedBy?: string | null }
  ).impersonatedBy;
  return {
    user: toAuthUser(session.user as BetterAuthSessionUser),
    sessionId: session.session.id,
    ...(impersonatedBy ? { impersonatedBy } : {}),
  };
}

// The current BetterAuth session's raw bearer token, for a channel that can't
// carry the session cookie: the collab WebSocket handshake, which hands the
// server an opaque token string. This is the same token shape
// mintBetterAuthSession returns and the bearer() plugin accepts, so
// verifyCollabToken can validate it via getSession (see verifyBetterAuthBearerToken).
// Reusing the live session's token (rather than minting a fresh session per
// doc-open) means no session-table sprawl and the collab connection lives
// exactly as long as the user's real session. Returns null when there is no
// BetterAuth session — e.g. a still-legacy session during the cutover, where the
// caller falls back to the __dali_sid credential.
export async function getBetterAuthCollabToken(
  request: Request,
): Promise<string | null> {
  const session = await getRequestSession(request);
  return session?.session.token ?? null;
}

// Validate a BetterAuth bearer token presented over the collab WS handshake.
// The bearer() plugin converts the Authorization header into the session
// cookie getSession reads.
export async function verifyBetterAuthBearerToken(
  token: string,
): Promise<{ userId: string; impersonated: boolean } | null> {
  if (!token) return null;
  const headers = new Headers({ authorization: `Bearer ${token}` });
  const session = await getWebSession(headers);
  if (!session) return null;
  const impersonatedBy = (session.session as { impersonatedBy?: string | null }).impersonatedBy;
  return { userId: session.user.id, impersonated: Boolean(impersonatedBy) };
}
