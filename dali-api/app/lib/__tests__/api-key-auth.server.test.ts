import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/api-key-usage.server", () => ({ recordApiKeyUsage: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { _resetForTests } from "~/lib/rate-limit";
import { authenticateApiKey, FAILED_KEY_CHECK_LIMIT, LAST_USED_INTERVAL_MS } from "~/lib/api-key-auth.server";
import { generateApiKey } from "~/lib/api-keys.server";
import { recordApiKeyUsage } from "~/lib/api-key-usage.server";

const recordUsage = recordApiKeyUsage as unknown as ReturnType<typeof vi.fn>;

const db = prisma as unknown as {
  apiKey: { findUnique: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn> };
  dALIMember: { findUnique: ReturnType<typeof vi.fn> };
};

const person = { id: "u1", daliEmail: "ada@example.edu", dartmouthEmail: null, netId: null, firstName: "Ada", lastName: "Lovelace", isService: false };
const bot = { ...person, id: "svc1", daliEmail: null, firstName: "Kiosk", lastName: "", isService: true };

const personal = generateApiKey("personal");
const service = generateApiKey("service");

const FUTURE = new Date(Date.now() + 86_400_000);

function keyRow(over: Record<string, unknown> = {}) {
  return {
    id: "k1",
    name: "CI",
    hash: personal.hash,
    scopes: ["mcp:read"],
    expiresAt: FUTURE,
    revokedAt: null,
    lastUsedAt: null,
    userId: "u1",
    serviceAccountId: null,
    user: person,
    serviceAccount: null,
    ...over,
  };
}

function serviceRow(policy: string, over: Record<string, unknown> = {}) {
  return keyRow({
    hash: service.hash,
    userId: null,
    serviceAccountId: "sa1",
    user: null,
    serviceAccount: { id: "sa1", policy, projectId: "p1", disabledAt: null, user: bot, ...over },
  });
}

const req = (raw?: string, ip = "9.9.9.9") =>
  new Request("http://x/api/v1/tools", {
    headers: { "Fly-Client-IP": ip, ...(raw ? { Authorization: `Bearer ${raw}` } : {}) },
  });

async function status(result: Awaited<ReturnType<typeof authenticateApiKey>>) {
  return result.ok ? 200 : result.response.status;
}

beforeEach(() => {
  vi.resetAllMocks();
  _resetForTests();
  db.apiKey.updateMany.mockResolvedValue({ count: 1 });
  db.dALIMember.findUnique.mockResolvedValue({ id: "m1" });
  recordUsage.mockResolvedValue(undefined);
});

describe("authenticateApiKey", () => {
  it("accepts a personal key and returns its owner, scopes and key id", async () => {
    db.apiKey.findUnique.mockResolvedValue(keyRow());
    const result = await authenticateApiKey(req(personal.raw));
    expect(result).toMatchObject({
      ok: true,
      keyId: "k1",
      keyName: "CI",
      scopes: ["mcp:read"],
      user: { id: "u1", firstName: "Ada" },
      serviceAccount: null,
    });
    expect(result.ok && "isService" in result.user).toBe(false);
  });

  it("looks the key up by the sha256 base64url hash, never the raw key", async () => {
    db.apiKey.findUnique.mockResolvedValue(keyRow());
    await authenticateApiKey(req(personal.raw));
    expect(db.apiKey.findUnique.mock.calls[0][0].where).toEqual({ hash: personal.hash });
    expect(JSON.stringify(db.apiKey.findUnique.mock.calls[0][0])).not.toContain(personal.raw);
  });

  it.each([
    ["no Authorization header", undefined],
    ["a token without a key prefix", "eyJhbGciOi.session.token"],
    ["an OAuth-style bearer", "abc123"],
  ])("answers 401 for %s without touching the database", async (_label, token) => {
    const out = await authenticateApiKey(req(token));
    expect(await status(out)).toBe(401);
    expect(db.apiKey.findUnique).not.toHaveBeenCalled();
    if (!out.ok) {
      expect(out.response.headers.get("WWW-Authenticate")).toContain("Bearer");
      expect(await out.response.json()).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
    }
  });

  it("never accepts a session cookie or a session bearer token", async () => {
    const cookieOnly = new Request("http://x/api/v1/tools", {
      headers: { Cookie: "better-auth.session_token=abc.def", "Fly-Client-IP": "9.9.9.9" },
    });
    expect(await status(await authenticateApiKey(cookieOnly))).toBe(401);
    expect(await status(await authenticateApiKey(req("abc.session-token-value")))).toBe(401);
    expect(db.apiKey.findUnique).not.toHaveBeenCalled();
  });

  it("refuses an unknown key, a revoked key and an expired key", async () => {
    db.apiKey.findUnique.mockResolvedValueOnce(null);
    expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(401);
    db.apiKey.findUnique.mockResolvedValueOnce(keyRow({ revokedAt: new Date() }));
    expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(401);
    db.apiKey.findUnique.mockResolvedValueOnce(keyRow({ expiresAt: new Date(Date.now() - 1000) }));
    expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(401);
  });

  it("accepts a key with no expiry and still refuses it once revoked or its account is off", async () => {
    db.dALIMember.findUnique.mockResolvedValue({ id: "m1" });
    db.apiKey.findUnique.mockResolvedValueOnce(keyRow({ expiresAt: null }));
    expect(await authenticateApiKey(req(personal.raw))).toMatchObject({ ok: true });
    db.apiKey.findUnique.mockResolvedValueOnce(keyRow({ expiresAt: null, revokedAt: new Date() }));
    expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(401);
    db.apiKey.findUnique.mockResolvedValueOnce({ ...serviceRow("project", { disabledAt: new Date() }), expiresAt: null });
    expect(await status(await authenticateApiKey(req(service.raw)))).toBe(401);
    db.apiKey.findUnique.mockResolvedValueOnce({ ...serviceRow("project"), expiresAt: null });
    expect(await authenticateApiKey(req(service.raw))).toMatchObject({ ok: true });
  });

  it("re-checks membership on every request, so an off-boarded member's key stops working", async () => {
    db.apiKey.findUnique.mockResolvedValue(keyRow());
    db.dALIMember.findUnique.mockResolvedValue(null);
    expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(401);
    expect(db.dALIMember.findUnique).toHaveBeenCalledWith({ where: { userId: "u1" }, select: { id: true } });
  });

  it("refuses a personal key whose owner is a service user, and a key whose prefix contradicts its owner", async () => {
    db.apiKey.findUnique.mockResolvedValueOnce(keyRow({ user: bot }));
    expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(401);
    db.apiKey.findUnique.mockResolvedValueOnce(keyRow({ hash: service.hash }));
    expect(await status(await authenticateApiKey(req(service.raw)))).toBe(401);
    db.apiKey.findUnique.mockResolvedValueOnce(serviceRow("member_read", {}));
    expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(401);
  });

  it("accepts a service-account key and reports its policy, with no membership check", async () => {
    db.apiKey.findUnique.mockResolvedValue(serviceRow("project"));
    const out = await authenticateApiKey(req(service.raw));
    expect(out).toMatchObject({ ok: true, user: { id: "svc1" }, serviceAccount: { id: "sa1", policy: "project", projectId: "p1" } });
    expect(db.dALIMember.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a key of a disabled service account", async () => {
    db.apiKey.findUnique.mockResolvedValue(serviceRow("member_read", { disabledAt: new Date() }));
    expect(await status(await authenticateApiKey(req(service.raw)))).toBe(401);
  });

  describe("surfaces", () => {
    it("refuses a public_site key on the tools surface and accepts it on the public surface", async () => {
      db.apiKey.findUnique.mockResolvedValue(serviceRow("public_site"));
      expect(await status(await authenticateApiKey(req(service.raw), { surface: "tools" }))).toBe(401);
      expect(await status(await authenticateApiKey(req(service.raw), { surface: "public" }))).toBe(200);
    });

    it.each([["member_read"], ["project"]])("refuses a %s key on the public surface", async (policy) => {
      db.apiKey.findUnique.mockResolvedValue(serviceRow(policy));
      expect(await status(await authenticateApiKey(req(service.raw), { surface: "public" }))).toBe(401);
    });

    it("refuses a personal key on the public surface", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow());
      expect(await status(await authenticateApiKey(req(personal.raw), { surface: "public" }))).toBe(401);
    });

    it("defaults to the tools surface", async () => {
      db.apiKey.findUnique.mockResolvedValue(serviceRow("public_site"));
      expect(await status(await authenticateApiKey(req(service.raw)))).toBe(401);
    });
  });

  describe("lastUsedAt", () => {
    it("is bumped when the key was never used, with the caller's address", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow());
      await authenticateApiKey(req(personal.raw, "1.2.3.4"));
      expect(db.apiKey.updateMany).toHaveBeenCalledTimes(1);
      expect(db.apiKey.updateMany.mock.calls[0][0]).toMatchObject({
        where: { id: "k1" },
        data: { lastUsedIp: "1.2.3.4", lastUsedAt: expect.any(Date) },
      });
    });

    it("is not bumped again within a minute", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow({ lastUsedAt: new Date(Date.now() - 10_000) }));
      await authenticateApiKey(req(personal.raw));
      expect(db.apiKey.updateMany).not.toHaveBeenCalled();
    });

    it("is bumped once a minute has passed, and guards the write against a concurrent bump", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow({ lastUsedAt: new Date(Date.now() - LAST_USED_INTERVAL_MS - 1000) }));
      await authenticateApiKey(req(personal.raw));
      expect(db.apiKey.updateMany.mock.calls[0][0].where.OR).toEqual([
        { lastUsedAt: null },
        { lastUsedAt: { lt: expect.any(Date) } },
      ]);
    });

    it("does not fail the request when the bump fails", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow());
      db.apiKey.updateMany.mockRejectedValue(new Error("db down"));
      expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(200);
    });
  });

  describe("usage counting", () => {
    it("counts every accepted request against the key, on both surfaces", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow({ lastUsedAt: new Date() }));
      await authenticateApiKey(req(personal.raw));
      expect(recordUsage).toHaveBeenCalledWith("k1", "http://x/api/v1/tools", expect.any(Date));

      db.apiKey.findUnique.mockResolvedValue(serviceRow("public_site"));
      const site = new Request("http://x/api/v1/public/projects", { headers: { Authorization: `Bearer ${service.raw}` } });
      await authenticateApiKey(site, { surface: "public" });
      expect(recordUsage).toHaveBeenLastCalledWith("k1", "http://x/api/v1/public/projects", expect.any(Date));
    });

    it("counts nothing for a refused key", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow({ revokedAt: new Date() }));
      await authenticateApiKey(req(personal.raw));
      db.apiKey.findUnique.mockResolvedValue(serviceRow("public_site"));
      await authenticateApiKey(req(service.raw));
      db.apiKey.findUnique.mockResolvedValue(null);
      await authenticateApiKey(req(personal.raw));
      expect(recordUsage).not.toHaveBeenCalled();
    });

    it("does not fail the request when counting fails", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow());
      recordUsage.mockRejectedValue(new Error("db down"));
      expect(await status(await authenticateApiKey(req(personal.raw)))).toBe(200);
    });
  });

  describe("failed key checks", () => {
    it("answers 429 to an unknown key once an address has failed too many times", async () => {
      db.apiKey.findUnique.mockResolvedValue(null);
      for (let i = 0; i < FAILED_KEY_CHECK_LIMIT.max; i++) {
        expect(await status(await authenticateApiKey(req(personal.raw, "6.6.6.6")))).toBe(401);
      }
      const out = await authenticateApiKey(req(personal.raw, "6.6.6.6"));
      expect(await status(out)).toBe(429);
      expect(!out.ok && out.response.headers.get("Retry-After")).toBeTruthy();
      expect(await status(await authenticateApiKey(req(personal.raw, "7.7.7.7")))).toBe(401);
    });

    it("counts malformed and missing bearer tokens", async () => {
      for (let i = 0; i < FAILED_KEY_CHECK_LIMIT.max; i++) await authenticateApiKey(req("garbage", "6.6.6.6"));
      expect(await status(await authenticateApiKey(req(undefined, "6.6.6.6")))).toBe(429);
    });

    it("never blocks a valid key, even from an address that failed too many times", async () => {
      db.apiKey.findUnique.mockResolvedValue(null);
      for (let i = 0; i < FAILED_KEY_CHECK_LIMIT.max + 2; i++) await authenticateApiKey(req(personal.raw, "6.6.6.6"));
      db.apiKey.findUnique.mockResolvedValue(keyRow());
      expect(await status(await authenticateApiKey(req(personal.raw, "6.6.6.6")))).toBe(200);
    });

    it("does not count revoked, expired or not-valid-here keys", async () => {
      const cases = [
        keyRow({ revokedAt: new Date() }),
        keyRow({ expiresAt: new Date(Date.now() - 1000) }),
        keyRow({ hash: service.hash, user: null, userId: null, serviceAccount: { id: "sa1", policy: "public_site", projectId: null, disabledAt: null, user: bot } }),
      ];
      for (const row of cases) {
        db.apiKey.findUnique.mockResolvedValue(row);
        for (let i = 0; i < FAILED_KEY_CHECK_LIMIT.max + 2; i++) {
          expect(await status(await authenticateApiKey(req(i % 2 ? personal.raw : service.raw, "5.5.5.5")))).toBe(401);
        }
      }
      db.apiKey.findUnique.mockResolvedValue(null);
      expect(await status(await authenticateApiKey(req(personal.raw, "5.5.5.5")))).toBe(401);
    });

    it("does not count successful checks", async () => {
      db.apiKey.findUnique.mockResolvedValue(keyRow());
      for (let i = 0; i < FAILED_KEY_CHECK_LIMIT.max + 5; i++) {
        expect(await status(await authenticateApiKey(req(personal.raw, "8.8.8.8")))).toBe(200);
      }
    });
  });
});
