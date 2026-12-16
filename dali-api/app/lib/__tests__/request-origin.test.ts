import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkRequestOrigin, rejectCrossOriginRequest } from "~/lib/request-origin.server";

const APP = "https://os.dali.dartmouth.edu";
const COOKIE = "__Secure-dali.session_token=abc";

function req(
  path: string,
  headers: Record<string, string> = {},
  method = "POST",
  base = "http://os.dali.dartmouth.edu",
): Request {
  return new Request(`${base}${path}`, { method, headers });
}

const allowed = (r: Request) => checkRequestOrigin(r).allowed;

beforeEach(() => {
  vi.stubEnv("API_BASE_URL", APP);
  vi.stubEnv("FRONTEND_URL", "");
  vi.stubEnv("DALI_APP_ENV", "prod");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("checkRequestOrigin", () => {
  it("allows a cookie request from the app's own origin", () => {
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Origin: APP }))).toBe(true);
  });

  it("rejects a cookie request from another site", () => {
    expect(checkRequestOrigin(req("/api/tasks", { Cookie: COOKIE, Origin: "https://evil.example" }))).toEqual({
      allowed: false,
      reason: "origin",
    });
  });

  it("rejects a cookie request from a sibling subdomain", () => {
    for (const origin of ["https://sites.dartmouth.edu", "https://dali.dartmouth.edu", "https://x.os.dali.dartmouth.edu"]) {
      expect(allowed(req("/auth/pair/approve", { Cookie: COOKIE, Origin: origin }))).toBe(false);
    }
  });

  it("rejects the app's host over plain http", () => {
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Origin: "http://os.dali.dartmouth.edu" }))).toBe(false);
  });

  it("rejects a sibling subdomain whatever the method", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(allowed(req("/api/tasks/1", { Cookie: COOKIE, Origin: "https://sites.dartmouth.edu" }, method))).toBe(false);
    }
  });

  it("never checks GET, HEAD or OPTIONS", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      expect(allowed(req("/api/tasks", { Cookie: COOKIE, Origin: "https://evil.example" }, method))).toBe(true);
    }
  });

  it("allows a bearer request that carries no cookie, with or without an Origin", () => {
    expect(allowed(req("/api/mobile/tasks", { Authorization: "Bearer tok" }))).toBe(true);
    expect(allowed(req("/api/mobile/tasks", { Authorization: "Bearer tok", Origin: "https://evil.example" }))).toBe(true);
  });

  it("allows a request with no credentials at all", () => {
    expect(allowed(req("/auth/pair/start", { Origin: "https://evil.example" }))).toBe(true);
  });

  it("still checks a request that sends a cookie next to a bearer token", () => {
    const headers = { Cookie: COOKIE, Authorization: "Bearer tok", Origin: "https://sites.dartmouth.edu" };
    expect(allowed(req("/api/tasks", headers))).toBe(false);
  });

  it("uses Sec-Fetch-Site when there is no Origin", () => {
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, "Sec-Fetch-Site": "same-origin" }))).toBe(true);
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, "Sec-Fetch-Site": "none" }))).toBe(true);
    expect(checkRequestOrigin(req("/api/tasks", { Cookie: COOKIE, "Sec-Fetch-Site": "same-site" }))).toEqual({
      allowed: false,
      reason: "fetch-site",
    });
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, "Sec-Fetch-Site": "cross-site" }))).toBe(false);
  });

  it("trusts Sec-Fetch-Site: same-origin on a hostname the env does not name", () => {
    const headers = { Cookie: COOKIE, Origin: "https://dali-api-prod.fly.dev", "Sec-Fetch-Site": "same-origin" };
    expect(allowed(req("/api/tasks", headers))).toBe(true);
  });

  it("allows a hostname the env does not name, when the page came from that same host over https", () => {
    const fly = "https://dali-os-staging.fly.dev";
    const onFly = (origin: string) => req("/api/tasks", { Cookie: COOKIE, Origin: origin }, "POST", "http://dali-os-staging.fly.dev");
    expect(allowed(onFly(fly))).toBe(true);
    expect(allowed(onFly("http://dali-os-staging.fly.dev"))).toBe(false);
    expect(allowed(onFly("https://evil.fly.dev"))).toBe(false);
  });

  it("rejects a same-site fetch even when its Referer names the app", () => {
    const headers = { Cookie: COOKIE, "Sec-Fetch-Site": "same-site", Referer: `${APP}/tasks` };
    expect(allowed(req("/api/tasks", headers))).toBe(false);
  });

  it("falls back to Referer when Origin and Sec-Fetch-Site are both absent", () => {
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Referer: `${APP}/tasks?x=1` }))).toBe(true);
    expect(checkRequestOrigin(req("/api/tasks", { Cookie: COOKIE, Referer: "https://sites.dartmouth.edu/a" }))).toEqual({
      allowed: false,
      reason: "referer",
    });
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Referer: "not a url" }))).toBe(false);
  });

  it("rejects an opaque Origin unless the browser vouches for the request", () => {
    expect(checkRequestOrigin(req("/api/tasks", { Cookie: COOKIE, Origin: "null" }))).toEqual({
      allowed: false,
      reason: "opaque-origin",
    });
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Origin: "null", "Sec-Fetch-Site": "cross-site" }))).toBe(false);
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Origin: "null", "Sec-Fetch-Site": "same-origin" }))).toBe(true);
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Origin: "null", Referer: `${APP}/tasks` }))).toBe(true);
  });

  it("allows a cookie request that carries none of the browser headers", () => {
    expect(allowed(req("/api/room-display/book", { Cookie: COOKIE, Authorization: "RoomDisplay tok" }))).toBe(true);
    expect(allowed(req("/api/tasks", { Cookie: COOKIE }))).toBe(true);
  });

  it("exempts the endpoints that take a signature, secret, key or token of their own", () => {
    const headers = { Cookie: COOKIE, Origin: "https://evil.example" };
    for (const path of [
      "/mcp",
      "/api/v1/tools",
      "/api/v1/tools/list_projects",
      "/api/v1/events",
      "/api/v1/public/projects",
      "/oauth/token",
      "/oauth/register",
      "/oauth/revoke",
      "/api/slack/events",
      "/api/slack/interactivity",
      "/api/webhooks/github",
      "/api/meeting-recordings/rec_1/result",
    ]) {
      expect(allowed(req(path, headers)), path).toBe(true);
    }
  });

  it("does not exempt lookalike paths or the cookie-backed parts of an exempt area", () => {
    const headers = { Cookie: COOKIE, Origin: "https://evil.example" };
    for (const path of [
      "/mcpx",
      "/api/v10/tools",
      "/oauth/consent",
      "/oauth/authorize",
      "/api/meeting-recordings/rec_1",
      "/api/meeting-recordings/rec_1/chunks",
      "/api/meeting-recordings/rec_1/result/extra",
      "/api/v1/../tasks",
      "/internal/jobs/tick",
      "/api/auth/passkey/delete-passkey",
      "/admin/impersonate",
      "/logout",
    ]) {
      expect(allowed(req(path, headers)), path).toBe(false);
    }
  });

  it("allows the configured frontend origin when it differs from the API", () => {
    vi.stubEnv("FRONTEND_URL", "https://app.example.test");
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Origin: "https://app.example.test" }))).toBe(true);
  });

  it("allows the request's own origin in dev only", () => {
    const local = () => req("/api/tasks", { Cookie: COOKIE, Origin: "http://localhost:4173" }, "POST", "http://localhost:4173");
    expect(allowed(local())).toBe(false);
    vi.stubEnv("DALI_APP_ENV", "dev");
    expect(allowed(local())).toBe(true);
    expect(allowed(req("/api/tasks", { Cookie: COOKIE, Origin: "https://evil.example" }, "POST", "http://localhost:4173"))).toBe(false);
  });
});

describe("rejectCrossOriginRequest", () => {
  it("answers 403 for a blocked request and nothing for an allowed one", async () => {
    const blocked = rejectCrossOriginRequest(req("/api/tasks", { Cookie: COOKIE, Origin: "https://sites.dartmouth.edu" }));
    expect(blocked?.status).toBe(403);
    expect(await blocked?.json()).toEqual({ error: "Cross-origin request blocked" });
    expect(rejectCrossOriginRequest(req("/api/tasks", { Cookie: COOKIE, Origin: APP }))).toBeNull();
  });

  it("logs the path and reason but no header values", () => {
    rejectCrossOriginRequest(req("/api/tasks?token=s3cret", { Cookie: COOKIE, Origin: "https://sites.dartmouth.edu" }));
    const line = vi.mocked(console.warn).mock.calls[0][0] as string;
    expect(line).toContain("/api/tasks");
    expect(line).not.toContain("s3cret");
    expect(line).not.toContain("abc");
  });
});
