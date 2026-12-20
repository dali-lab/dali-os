import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { id: string; token: string; userId: string; grantId?: string; expiresAt: Date };

const h = vi.hoisted(() => ({ sessions: new Map<string, Row>(), getSession: vi.fn(), createSession: vi.fn() }));

vi.mock("~/lib/betterauth.server", async () => {
  const { getSessionApi } = await import("~/test-utils/betterauth");
  return {
    auth: {
      api: { getSession: getSessionApi(h.getSession) },
      $context: Promise.resolve({ internalAdapter: { createSession: h.createSession } }),
    },
  };
});
vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth, resetLastActiveThrottle } from "~/lib/auth";
import { verifyCollabToken } from "~/collab/auth";
import { getCollabToken } from "~/lib/collab-token.server";
import { authenticateMcpRequest } from "~/lib/mcp-auth.server";
import { mintBetterAuthSession } from "~/lib/betterauth-session.server";
import { getBetterAuthUser } from "~/lib/betterauth-compat.server";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  oAuthGrant: { findUnique: Fn; update: Fn };
  dALIMember: { findUnique: Fn };
  $executeRaw: Fn;
};

const USER = { id: "u1", daliEmail: "ada@dali.example.edu", firstName: "Ada", lastName: "Lovelace" };
const COOKIE = /dali\.session_token=([^;]+)/;

function tokenOf(headers: Headers): string | null {
  const bearer = headers.get("authorization")?.replace(/^Bearer /, "");
  return bearer ?? headers.get("cookie")?.match(COOKIE)?.[1] ?? null;
}

const bearer = (token: string, path = "/api/projects", method = "GET") =>
  new Request(`http://localhost${path}`, { method, headers: { Authorization: `Bearer ${token}` } });

beforeEach(() => {
  vi.resetAllMocks();
  resetLastActiveThrottle();
  h.sessions.clear();
  let n = 0;
  h.createSession.mockImplementation(async (userId: string, _dontRemember: boolean, override: Partial<Row>) => {
    n += 1;
    const row = { id: `s${n}`, token: `tok${n}`, userId, expiresAt: new Date(Date.now() + 60_000), ...override };
    h.sessions.set(row.token, row);
    return row;
  });
  h.getSession.mockImplementation(async ({ headers }: { headers: Headers }) => {
    const row = h.sessions.get(tokenOf(headers) ?? "");
    return row ? { session: row, user: USER } : null;
  });
  db.oAuthGrant.findUnique.mockResolvedValue({
    id: "g1",
    revokedAt: null,
    scopes: ["mcp:read"],
    clientId: "c1",
    client: { name: "Connector", requireMembership: true },
  });
  db.oAuthGrant.update.mockResolvedValue({});
  db.dALIMember.findUnique.mockResolvedValue({ id: "m1" });
  db.$executeRaw.mockResolvedValue(1);
});

describe("a session issued to an OAuth client", () => {
  const mint = () => mintBetterAuthSession({ userId: "u1", grantId: "g1", expiresInSec: 3600 });

  it.each([
    ["GET", "/api/projects"],
    ["POST", "/api/tasks/t1/move"],
    ["GET", "/api/v1/tools"],
    ["GET", "/api/notifications/stream"],
    ["GET", "/oauth/authorize"],
  ])("is refused by requireAuth on %s %s", async (method, path) => {
    const { token } = await mint();
    const result = await requireAuth(bearer(token, path, method));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.response.status).toBe(401);
    expect(!result.ok && result.reason).toBe("not_found");
  });

  it("is refused when presented as a session cookie", async () => {
    const { token } = await mint();
    const request = new Request("http://localhost/api/projects", { headers: { Cookie: `dali.session_token=${token}` } });
    expect((await requireAuth(request)).ok).toBe(false);
    expect(await getBetterAuthUser(request)).toBeNull();
  });

  it("is refused by the collab socket and is never handed out as a collab token", async () => {
    const { token } = await mint();
    await expect(verifyCollabToken(token)).rejects.toThrow("Invalid session");
    expect(await getCollabToken(bearer(token))).toBeNull();
  });

  it("still authenticates on /mcp with the scopes of its grant", async () => {
    const { token } = await mint();
    const result = await authenticateMcpRequest(bearer(token, "/mcp", "POST"));
    expect(result).toMatchObject({ ok: true, grantId: "g1", scopes: ["mcp:read"], user: { id: "u1" } });
  });
});

describe("sessions that are not OAuth grants", () => {
  it.each([
    ["a desktop pairing session", { userId: "u1", expiresInSec: 3600, userAgent: "DALI Desktop", ipAddress: "203.0.113.9" }],
    ["a handoff or sign-in session", { userId: "u1", userAgent: "DALI Desktop webview", ipAddress: "203.0.113.9" }],
  ])("accept %s as a bearer everywhere but /mcp", async (_label, args) => {
    const { token } = await mintBetterAuthSession(args);
    const result = await requireAuth(bearer(token, "/api/mobile/home"));
    expect(result).toMatchObject({ ok: true, user: { sub: "u1" } });
    expect(await verifyCollabToken(token)).toEqual({ sub: "u1", impersonated: false });
    expect(await getCollabToken(bearer(token))).toBe(token);
    const mcp = await authenticateMcpRequest(bearer(token, "/mcp", "POST"));
    expect(mcp.ok).toBe(false);
  });

  it("accept a browser cookie session", async () => {
    const { token } = await mintBetterAuthSession({ userId: "u1" });
    const request = new Request("http://localhost/documents/p1", { headers: { Cookie: `dali.session_token=${token}` } });
    expect(await requireAuth(request)).toMatchObject({ ok: true, user: { sub: "u1" } });
  });
});
