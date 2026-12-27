// The collab-specific BetterAuth helpers: minting the live session's bearer
// token for the WS handshake, and validating a bearer token the collab server
// receives. getSession is mocked (same style as mcp-auth.betterauth.test.ts).

import { describe, it, expect, beforeEach, vi } from "vitest";

const mockGetSession = vi.hoisted(() => vi.fn());

const setCookies = vi.hoisted(() => ({ value: [] as string[] }));
vi.mock("~/lib/betterauth.server", async () => {
  const { getSessionApi } = await import("~/test-utils/betterauth");
  return { auth: { api: { getSession: getSessionApi(mockGetSession, () => setCookies.value) } } };
});
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));

import {
  getBetterAuthCollabToken,
  getBetterAuthUser,
  resolveBetterAuthAuth,
  verifyBetterAuthBearerToken,
} from "~/lib/betterauth-compat.server";
import { withRefreshedSessionCookies } from "~/lib/session-cookie-refresh.server";

beforeEach(() => {
  vi.clearAllMocks();
  setCookies.value = [];
});

describe("rolled session cookies", () => {
  const ROLLED = "dali.session_token=tok.sig; Max-Age=2592000; Path=/";
  const browser = () => new Request("http://x", { headers: { cookie: "dali.session_token=tok.sig" } });

  it("holds the cookie BetterAuth rolls so the response carries it", async () => {
    setCookies.value = [ROLLED];
    mockGetSession.mockResolvedValue({ session: { id: "s1", token: "tok" }, user: { id: "u1" } });
    const req = browser();
    await resolveBetterAuthAuth(req);
    expect(withRefreshedSessionCookies(req, new Response("ok")).headers.getSetCookie()).toEqual([ROLLED]);
  });

  it.each([
    ["there is no session", null],
    ["the session is an OAuth grant", { session: { id: "s1", token: "tok", grantId: "g1" }, user: { id: "u1" } }],
  ])("holds nothing when %s", async (_, session) => {
    setCookies.value = [ROLLED];
    mockGetSession.mockResolvedValue(session);
    const req = browser();
    expect(await resolveBetterAuthAuth(req)).toBeNull();
    expect(withRefreshedSessionCookies(req, new Response("ok")).headers.getSetCookie()).toEqual([]);
  });
});

describe("getBetterAuthCollabToken", () => {
  it("returns the live session's raw token", async () => {
    mockGetSession.mockResolvedValue({
      session: { token: "sess-tok" },
      user: { id: "u1" },
    });
    const req = new Request("http://x", {
      headers: { cookie: "dali.session_token=abc" },
    });
    expect(await getBetterAuthCollabToken(req)).toBe("sess-tok");
    expect(mockGetSession).toHaveBeenCalledWith({ headers: req.headers, returnHeaders: true });
  });

  it("returns null when there is no BetterAuth session", async () => {
    mockGetSession.mockResolvedValue(null);
    expect(await getBetterAuthCollabToken(new Request("http://x"))).toBeNull();
  });

  it("shares one session lookup with requireAuth's resolver on the same request", async () => {
    mockGetSession.mockResolvedValue({
      session: { id: "s1", token: "sess-tok" },
      user: { id: "u1", email: "a@x.edu" },
    });
    const req = new Request("http://x", { headers: { cookie: "dali.session_token=abc" } });
    const [resolved, token, user] = await Promise.all([
      resolveBetterAuthAuth(req),
      getBetterAuthCollabToken(req),
      getBetterAuthUser(req),
    ]);
    expect(resolved?.sessionId).toBe("s1");
    expect(token).toBe("sess-tok");
    expect(user?.sub).toBe("u1");
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it("looks the session up again for a different request", async () => {
    mockGetSession.mockResolvedValue({ session: { token: "t" }, user: { id: "u1" } });
    await getBetterAuthCollabToken(new Request("http://x"));
    await getBetterAuthCollabToken(new Request("http://x"));
    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });

  it("retries the lookup on the same request after a failure", async () => {
    mockGetSession.mockRejectedValueOnce(new Error("db down")).mockResolvedValue(null);
    const req = new Request("http://x");
    await expect(getBetterAuthCollabToken(req)).rejects.toThrow("db down");
    expect(await getBetterAuthCollabToken(req)).toBeNull();
  });
});

describe("verifyBetterAuthBearerToken", () => {
  it("validates via an Authorization: Bearer header and returns the userId", async () => {
    mockGetSession.mockResolvedValue({
      session: { token: "t" },
      user: { id: "u2" },
    });
    expect(await verifyBetterAuthBearerToken("raw-tok")).toEqual({ userId: "u2", impersonated: false });
    const arg = mockGetSession.mock.calls[0][0] as { headers: Headers };
    expect(arg.headers.get("authorization")).toBe("Bearer raw-tok");
  });

  it("flags a session an admin started as someone else", async () => {
    mockGetSession.mockResolvedValue({
      session: { token: "t", impersonatedBy: "admin-1" },
      user: { id: "u2" },
    });
    expect(await verifyBetterAuthBearerToken("raw-tok")).toEqual({ userId: "u2", impersonated: true });
  });

  it("returns null for an empty token without calling getSession", async () => {
    expect(await verifyBetterAuthBearerToken("")).toBeNull();
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("returns null when getSession rejects the token", async () => {
    mockGetSession.mockResolvedValue(null);
    expect(await verifyBetterAuthBearerToken("bad")).toBeNull();
  });
});
