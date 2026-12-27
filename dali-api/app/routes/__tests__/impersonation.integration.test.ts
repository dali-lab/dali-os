import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { prisma } from "~/lib/db.server";
import { auth } from "~/lib/betterauth.server";
import { mintBetterAuthSession } from "~/lib/betterauth-session.server";
import { appendBetterAuthSessionCookie } from "~/lib/betterauth-cookie.server";
import { action as impersonate } from "~/routes/admin.impersonate";
import { action as stopImpersonating } from "~/routes/admin.stop-impersonating";

const ORIGIN = "http://localhost:3001";

async function sessionCookie(userId: string): Promise<{ cookie: string; token: string }> {
  const { token } = await mintBetterAuthSession({ userId });
  const headers = new Headers();
  await appendBetterAuthSessionCookie(headers, token);
  return { cookie: cookiePairs(headers), token };
}

function cookiePairs(headers: Headers): string {
  return headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");
}

function authRequest(pathname: string, cookie: string, init: { method?: string; body?: unknown; bearer?: string } = {}) {
  const method = init.method ?? "POST";
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${pathname}`, {
      method,
      headers: {
        origin: ORIGIN,
        ...(cookie ? { cookie } : {}),
        ...(init.bearer ? { authorization: `Bearer ${init.bearer}` } : {}),
        ...(method === "POST" ? { "content-type": "application/json" } : {}),
      },
      body: method === "POST" ? JSON.stringify(init.body ?? {}) : undefined,
    }),
  );
}

function formPost(pathname: string, cookie: string, fields: Record<string, string> = {}) {
  return new Request(`${ORIGIN}${pathname}`, {
    method: "POST",
    headers: { cookie, origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
}

async function startImpersonation() {
  const admin = await prisma.user.create({ data: { firstName: "Grace", lastName: "Hopper", email: "grace@example.test" } });
  await prisma.adminMembership.create({ data: { userId: admin.id } });
  const member = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test" } });
  const memberOwn = await mintBetterAuthSession({ userId: member.id });
  const adminSession = await sessionCookie(admin.id);

  const res = await impersonate({ request: formPost("/admin/impersonate", adminSession.cookie, { userId: member.id }) });
  const impersonationCookie = cookiePairs(res.headers);
  return { admin, member, memberOwn, adminSession, res, impersonationCookie };
}

describe("auth library admin endpoints over HTTP", () => {
  it("are not found even for a user whose stored role is admin", async () => {
    const formerAdmin = await prisma.user.create({
      data: { firstName: "Old", lastName: "Admin", email: "old@example.test", role: "admin" },
    });
    const victim = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test" } });
    const victimSession = await mintBetterAuthSession({ userId: victim.id });
    const { cookie, token } = await sessionCookie(formerAdmin.id);

    const calls: [string, string, unknown][] = [
      ["POST", "/admin/list-user-sessions", { userId: victim.id }],
      ["GET", "/admin/list-users", undefined],
      ["POST", "/admin/update-user", { userId: victim.id, data: { email: "taken@example.test" } }],
      ["POST", "/admin/impersonate-user", { userId: victim.id }],
      ["POST", "/admin/remove-user", { userId: victim.id }],
      ["POST", "/admin/set-role", { userId: victim.id, role: "admin" }],
      ["POST", "/admin/revoke-user-sessions", { userId: victim.id }],
      ["POST", "/admin/ban-user", { userId: victim.id }],
    ];
    for (const [method, pathname, body] of calls) {
      for (const res of [
        await authRequest(pathname, cookie, { method, body }),
        await authRequest(pathname, "", { method, body, bearer: token }),
      ]) {
        expect(res.status, pathname).toBe(404);
        expect(await res.text(), pathname).not.toContain(victimSession.token);
      }
    }

    const after = await prisma.user.findUniqueOrThrow({ where: { id: victim.id } });
    expect(after).toMatchObject({ email: "ada@example.test", role: null, banned: false });
    expect(await prisma.authSession.count({ where: { userId: victim.id } })).toBe(1);
    expect(await prisma.authSession.count({ where: { impersonatedBy: formerAdmin.id } })).toBe(0);
  });
});

describe("impersonation (real auth library and database)", () => {
  it("starts a session as the member and leaves the admin's stored role alone", async () => {
    const { admin, member, res } = await startImpersonation();

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
    const sessions = await prisma.authSession.findMany({ where: { impersonatedBy: admin.id } });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].userId).toBe(member.id);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "admin.impersonate.start", userId: admin.id } })).toBe(1);
  });

  it("clears the role an earlier version left on the admin", async () => {
    const admin = await prisma.user.create({ data: { firstName: "Grace", lastName: "Hopper", email: "grace@example.test", role: "admin" } });
    await prisma.adminMembership.create({ data: { userId: admin.id } });
    const member = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test" } });
    const { cookie } = await sessionCookie(admin.id);

    const res = await impersonate({ request: formPost("/admin/impersonate", cookie, { userId: member.id }) });

    expect(res.headers.get("Location")).toBe("/");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBe("user");
  });

  it("does not start a session for someone without AdminMembership, whatever their stored role", async () => {
    const formerAdmin = await prisma.user.create({ data: { firstName: "Old", lastName: "Admin", email: "old@example.test", role: "admin" } });
    const member = await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace", email: "ada@example.test" } });
    const { cookie } = await sessionCookie(formerAdmin.id);

    const res = await impersonate({ request: formPost("/admin/impersonate", cookie, { userId: member.id }) });

    expect(res.headers.get("Location")).toBe("/");
    expect(await prisma.authSession.count({ where: { impersonatedBy: { not: null } } })).toBe(0);
  });

  it("refuses the auth library's own endpoints on the impersonation session", async () => {
    const { member, memberOwn, impersonationCookie } = await startImpersonation();

    const listed = await authRequest("/list-sessions", impersonationCookie, { method: "GET" });
    expect(listed.status).toBe(403);
    expect(await listed.text()).not.toContain(memberOwn.token);

    for (const [method, pathname, body] of [
      ["GET", "/passkey/generate-register-options", undefined],
      ["POST", "/passkey/verify-registration", { response: {} }],
      ["POST", "/passkey/delete-passkey", { id: "pk_1" }],
      ["POST", "/revoke-sessions", {}],
      ["POST", "/revoke-other-sessions", {}],
      ["POST", "/revoke-session", { token: memberOwn.token }],
      ["POST", "/update-user", { name: "Changed" }],
    ] as const) {
      const res = await authRequest(pathname, impersonationCookie, { method, body });
      expect(res.status, pathname).toBe(403);
    }

    expect(await prisma.authSession.count({ where: { userId: member.id, impersonatedBy: null } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).name).toBe("");
    expect(await prisma.passkey.count()).toBe(0);
  });

  it("refuses the same endpoints when the impersonation session is sent only as a bearer token", async () => {
    const { member, memberOwn } = await startImpersonation();
    const { token } = await prisma.authSession.findFirstOrThrow({ where: { impersonatedBy: { not: null } } });

    for (const [method, pathname, body] of [
      ["GET", "/list-sessions", undefined],
      ["GET", "/passkey/generate-register-options", undefined],
      ["POST", "/revoke-other-sessions", {}],
      ["POST", "/revoke-session", { token: memberOwn.token }],
      ["POST", "/update-user", { name: "Changed" }],
    ] as const) {
      const res = await authRequest(pathname, "", { method, body, bearer: token });
      expect(res.status, pathname).toBe(403);
      expect(await res.text(), pathname).not.toContain(memberOwn.token);
    }
    expect(await prisma.authSession.count({ where: { userId: member.id, impersonatedBy: null } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).firstName).toBe("Ada");

    const ownBearer = await authRequest("/list-sessions", "", { method: "GET", bearer: memberOwn.token });
    expect(ownBearer.status).toBe(200);
  });

  it("still answers get-session on the impersonation session", async () => {
    const { member, admin, impersonationCookie } = await startImpersonation();
    const res = await authRequest("/get-session", impersonationCookie, { method: "GET" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: { id: string }; session: { impersonatedBy: string } };
    expect(body.user.id).toBe(member.id);
    expect(body.session.impersonatedBy).toBe(admin.id);
  });

  it("refuses a second impersonation from inside the first", async () => {
    const { admin, member, impersonationCookie } = await startImpersonation();
    await prisma.adminMembership.create({ data: { userId: member.id } });
    const third = await prisma.user.create({ data: { firstName: "Alan", lastName: "Turing", email: "alan@example.test" } });

    const res = await impersonate({ request: formPost("/admin/impersonate", impersonationCookie, { userId: third.id }) });

    expect(res.headers.get("Location")).toBe("/");
    expect(await prisma.authSession.count({ where: { userId: third.id } })).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).role).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "admin.impersonate.start" } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).role).toBeNull();
  });

  it("stops impersonating and hands the admin their own session back", async () => {
    const { admin, member, adminSession, impersonationCookie } = await startImpersonation();

    const res = await stopImpersonating({ request: formPost("/admin/stop-impersonating", impersonationCookie) });

    expect(res.status).toBe(302);
    expect(await prisma.authSession.count({ where: { impersonatedBy: admin.id } })).toBe(0);
    const restored = await auth.api.getSession({ headers: new Headers({ cookie: cookiePairs(res.headers) }) });
    expect(restored?.user.id).toBe(admin.id);
    expect(restored?.session.token).toBe(adminSession.token);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "admin.impersonate.stop" } });
    expect(audit.userId).toBe(admin.id);
    expect(audit.targetId).toBe(member.id);
  });
});

describe("reset_auth_plugin_admin_role migration", () => {
  it("resets every role that contains admin and nothing else", async () => {
    const make = (email: string, role: string | null) =>
      prisma.user.create({ data: { firstName: "A", lastName: "B", email, role } });
    const [a, b, c, d, e] = await Promise.all([
      make("a@example.test", "admin"),
      make("b@example.test", "user,admin"),
      make("c@example.test", "user"),
      make("d@example.test", null),
      make("e@example.test", "editor"),
    ]);

    const sql = readFileSync(
      path.resolve(__dirname, "../../../prisma/migrations/20261214130000_reset_auth_plugin_admin_role/migration.sql"),
      "utf8",
    );
    await prisma.$executeRawUnsafe(sql);

    const role = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).role;
    expect(await role(a.id)).toBe("user");
    expect(await role(b.id)).toBe("user");
    expect(await role(c.id)).toBe("user");
    expect(await role(d.id)).toBeNull();
    expect(await role(e.id)).toBe("editor");
    expect(await prisma.user.count({ where: { role: { contains: "admin" } } })).toBe(0);
  });
});
