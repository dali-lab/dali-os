import { getApiBaseUrl, getAppEnv, getFrontendUrl } from "~/lib/app-env";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Each handler here authenticates with its own signature, secret, key or bearer token, never the cookie.
const NON_COOKIE_PATHS = [
  "/mcp",
  "/api/v1",
  "/oauth/token",
  "/oauth/register",
  "/oauth/revoke",
  "/api/slack",
  "/api/webhooks",
];
const NON_COOKIE_PATTERNS = [/^\/api\/meeting-recordings\/[^/]+\/result\/?$/];

function isNonCookiePath(pathname: string): boolean {
  return (
    NON_COOKIE_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    NON_COOKIE_PATTERNS.some((re) => re.test(pathname))
  );
}

function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function allowedRequestOrigins(request: Request): Set<string> {
  const allowed = new Set<string>();
  for (const base of [getApiBaseUrl(), getFrontendUrl()]) {
    const origin = originOf(base);
    if (origin) allowed.add(origin);
  }
  const own = new URL(request.url);
  // Fly terminates TLS, so the app sees http:// for a page the browser loaded over https from this same host.
  allowed.add(`https://${own.host}`);
  // Local runs are reached on whatever port the dev server or test runner picked.
  if (getAppEnv() === "dev") allowed.add(own.origin);
  return allowed;
}

export type OriginVerdict =
  | { allowed: true }
  | { allowed: false; reason: "origin" | "referer" | "fetch-site" | "opaque-origin" };

export function checkRequestOrigin(request: Request): OriginVerdict {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return { allowed: true };
  if (!request.headers.get("Cookie")) return { allowed: true };
  if (isNonCookiePath(new URL(request.url).pathname)) return { allowed: true };

  const allowed = allowedRequestOrigins(request);
  const origin = request.headers.get("Origin");
  const namedOrigin = origin && origin !== "null" ? origin : null;
  if (namedOrigin && allowed.has(namedOrigin)) return { allowed: true };

  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite === "same-origin" || fetchSite === "none") return { allowed: true };
  if (namedOrigin) return { allowed: false, reason: "origin" };
  if (fetchSite) return { allowed: false, reason: "fetch-site" };

  const referer = request.headers.get("Referer");
  if (referer) {
    const refererOrigin = originOf(referer);
    return refererOrigin && allowed.has(refererOrigin)
      ? { allowed: true }
      : { allowed: false, reason: "referer" };
  }

  if (origin === "null") return { allowed: false, reason: "opaque-origin" };

  // No Origin, Referer or Sec-Fetch-Site: not a current browser, which always sends Origin on these methods.
  return { allowed: true };
}

export function rejectCrossOriginRequest(request: Request): Response | null {
  const verdict = checkRequestOrigin(request);
  if (verdict.allowed) return null;
  console.warn(
    `[origin-check] blocked ${request.method} ${new URL(request.url).pathname} (${verdict.reason})`,
  );
  return Response.json({ error: "Cross-origin request blocked" }, { status: 403 });
}
