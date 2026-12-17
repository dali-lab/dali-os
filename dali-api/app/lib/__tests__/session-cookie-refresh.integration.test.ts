import { describe, expect, it } from "vitest";

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { mintBetterAuthSession } from "~/lib/betterauth-session.server";
import { appendBetterAuthSessionCookie } from "~/lib/betterauth-cookie.server";
import { withRefreshedSessionCookies } from "~/lib/session-cookie-refresh.server";

const DAY = 24 * 60 * 60;

async function browserRequest(expiresInSec: number) {
  const user = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace" } });
  const { token } = await mintBetterAuthSession({ userId: user.id, expiresInSec });
  const headers = new Headers();
  await appendBetterAuthSessionCookie(headers, token);
  const cookie = headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  return { token, request: new Request("http://localhost:3001/home", { headers: { cookie } }) };
}

const sessionCookies = (response: Response) =>
  response.headers.getSetCookie().filter((c) => /dali\.session_token=/.test(c));

describe("rolling session cookie (real BetterAuth and database)", () => {
  it("renews the browser cookie along with the session once it is due", async () => {
    const { token, request } = await browserRequest(20 * DAY);
    const auth = await requireAuth(request);
    expect(auth.ok).toBe(true);

    const cookies = sessionCookies(withRefreshedSessionCookies(request, new Response("ok")));
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/Max-Age=2592000/);

    const row = await prisma.authSession.findUnique({ where: { token }, select: { expiresAt: true } });
    expect(row!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY * 1000);
  });

  it("sends no cookie for a session that isn't due yet", async () => {
    const { request } = await browserRequest(30 * DAY);
    expect((await requireAuth(request)).ok).toBe(true);
    expect(sessionCookies(withRefreshedSessionCookies(request, new Response("ok")))).toEqual([]);
  });
});
