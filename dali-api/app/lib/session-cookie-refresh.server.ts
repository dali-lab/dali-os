import { parseBearerHeader } from "~/lib/cookies";

const held = new WeakMap<Request, string[]>();
const SESSION_TOKEN_COOKIE = /^(?:__Secure-)?dali\.session_token=/;

/** Keep the cookies BetterAuth set while reading a browser session, so the response can carry them. */
export function holdRefreshedSessionCookies(request: Request, headers: Headers | null | undefined): void {
  if (!headers || parseBearerHeader(request)) return;
  const cookies = headers.getSetCookie();
  if (cookies.length > 0) held.set(request, cookies);
}

/** Append held cookies unless the route already set the session cookie itself (sign-in, sign-out, impersonation). */
export function withRefreshedSessionCookies(request: Request, response: Response): Response {
  const cookies = held.get(request);
  if (!cookies) return response;
  held.delete(request);
  if (response.headers.getSetCookie().some((c) => SESSION_TOKEN_COOKIE.test(c))) return response;
  try {
    for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const cookie of cookies) copy.headers.append("Set-Cookie", cookie);
    return copy;
  }
}
