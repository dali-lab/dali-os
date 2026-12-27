import { describe, expect, it } from "vitest";

import { prisma } from "~/lib/db.server";
import { auth } from "~/lib/betterauth.server";
import { requireAuth } from "~/lib/auth";
import { verifyCollabToken } from "~/collab/auth";
import { authenticateMcpRequest } from "~/lib/mcp-auth.server";
import { mintBetterAuthSession } from "~/lib/betterauth-session.server";
import { appendBetterAuthSessionCookie } from "~/lib/betterauth-cookie.server";

const ORIGIN = "http://localhost:3001";

async function setUp() {
  const user = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test" } });
  await prisma.dALIMember.create({ data: { userId: user.id } });
  const client = await prisma.oAuthClient.create({
    data: {
      clientId: "connector-1",
      name: "Connector",
      redirectUris: ["https://connector.example.test/callback"],
      allowedScopes: ["mcp:read"],
      requireMembership: true,
    },
  });
  const grant = await prisma.oAuthGrant.create({
    data: { userId: user.id, clientId: client.clientId, name: client.name, scopes: ["mcp:read"] },
  });
  const oauth = await mintBetterAuthSession({ userId: user.id, grantId: grant.id, expiresInSec: 3600 });
  const desktop = await mintBetterAuthSession({ userId: user.id, expiresInSec: 3600 });
  const browser = await mintBetterAuthSession({ userId: user.id });
  return { user, grant, oauth, desktop, browser };
}

const bearer = (token: string, pathname: string, method = "GET") =>
  new Request(`${ORIGIN}${pathname}`, { method, headers: { authorization: `Bearer ${token}`, origin: ORIGIN } });

async function signedCookie(token: string): Promise<string> {
  const headers = new Headers();
  await appendBetterAuthSessionCookie(headers, token);
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

describe("a session issued to an OAuth client", () => {
  it("is refused by web routes and the collab socket, as a bearer or a cookie", async () => {
    const { oauth } = await setUp();
    for (const [method, pathname] of [["GET", "/api/projects"], ["POST", "/api/tasks/t1/move"], ["GET", "/oauth/authorize"]]) {
      const result = await requireAuth(bearer(oauth.token, pathname, method));
      expect(result.ok, pathname).toBe(false);
      expect(!result.ok && result.response.status, pathname).toBe(401);
    }
    const viaCookie = new Request(`${ORIGIN}/api/projects`, { headers: { cookie: await signedCookie(oauth.token) } });
    expect((await requireAuth(viaCookie)).ok).toBe(false);
    await expect(verifyCollabToken(oauth.token)).rejects.toThrow("Invalid session");
  });

  it("is refused by the auth library's own endpoints and never reads the member's other sessions", async () => {
    const { oauth, desktop, browser } = await setUp();
    for (const [method, pathname] of [
      ["GET", "/get-session"],
      ["GET", "/list-sessions"],
      ["POST", "/revoke-other-sessions"],
      ["GET", "/passkey/list-user-passkeys"],
    ]) {
      for (const request of [
        bearer(oauth.token, `/api/auth${pathname}`, method),
        new Request(`${ORIGIN}/api/auth${pathname}`, {
          method,
          headers: { cookie: await signedCookie(oauth.token), origin: ORIGIN },
        }),
      ]) {
        const res = await auth.handler(request);
        const body = await res.text();
        expect(res.status, pathname).toBe(401);
        expect(body, pathname).not.toContain(desktop.token);
        expect(body, pathname).not.toContain(browser.token);
      }
    }
    expect(await prisma.authSession.count()).toBe(3);
  });

  it("still authenticates on /mcp with the scopes of its grant", async () => {
    const { oauth, grant, user } = await setUp();
    const result = await authenticateMcpRequest(bearer(oauth.token, "/mcp", "POST"));
    expect(result).toMatchObject({ ok: true, grantId: grant.id, scopes: ["mcp:read"], user: { id: user.id } });
  });
});

describe("desktop, mobile and browser sessions", () => {
  it("keep working on web routes, the collab socket and the auth library, and stay off /mcp", async () => {
    const { desktop, browser, user } = await setUp();
    expect(await requireAuth(bearer(desktop.token, "/api/mobile/home"))).toMatchObject({ ok: true, user: { sub: user.id } });
    expect(await verifyCollabToken(desktop.token)).toEqual({ sub: user.id, impersonated: false });
    const viaCookie = new Request(`${ORIGIN}/documents/p1`, { headers: { cookie: await signedCookie(browser.token) } });
    expect(await requireAuth(viaCookie)).toMatchObject({ ok: true, user: { sub: user.id } });

    const asBearer = await auth.handler(bearer(desktop.token, "/api/auth/get-session"));
    expect(asBearer.status).toBe(200);
    expect(await asBearer.json()).toMatchObject({ user: { id: user.id } });
    const asCookie = await auth.handler(
      new Request(`${ORIGIN}/api/auth/get-session`, { headers: { cookie: await signedCookie(browser.token) } }),
    );
    expect(await asCookie.json()).toMatchObject({ user: { id: user.id } });

    expect((await authenticateMcpRequest(bearer(desktop.token, "/mcp", "POST"))).ok).toBe(false);
  });
});
