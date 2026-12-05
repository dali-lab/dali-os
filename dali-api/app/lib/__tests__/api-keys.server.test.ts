import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
const h = vi.hoisted(() => ({
  isLabMemberOrAlum: vi.fn(),
  isAdmin: vi.fn(),
  currentTerm: vi.fn(),
  logAuditEvent: vi.fn(),
}));
vi.mock("~/lib/roles", () => ({
  isLabMemberOrAlum: h.isLabMemberOrAlum,
  isAdmin: h.isAdmin,
  currentTerm: h.currentTerm,
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: h.logAuditEvent }));

import { prisma } from "~/lib/db.server";
import {
  MAX_KEYS_PER_OWNER,
  createApiKey,
  generateApiKey,
  hashApiKey,
  keyKindOf,
  listApiKeys,
  resolveExpiry,
  PERSONAL_EXPIRY_CHOICES,
  SERVICE_EXPIRY_CHOICES,
  revokeApiKey,
  toApiKeyView,
} from "~/lib/api-keys.server";

const db = prisma as unknown as {
  apiKey: Record<string, ReturnType<typeof vi.fn>>;
  serviceAccount: { findUnique: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
  $executeRaw: ReturnType<typeof vi.fn>;
};

const NOW = new Date("2026-12-04T12:00:00Z");
const DAY = 86_400_000;
const USER = { kind: "user" as const, userId: "u1" };
const ACCOUNT = { kind: "serviceAccount" as const, serviceAccountId: "sa1" };

beforeEach(() => {
  vi.resetAllMocks();
  h.isLabMemberOrAlum.mockResolvedValue(true);
  h.isAdmin.mockResolvedValue(false);
  h.currentTerm.mockResolvedValue({ endDate: new Date("2027-03-10T00:00:00Z") });
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.$executeRaw.mockResolvedValue(0);
  db.apiKey.count.mockResolvedValue(0);
  db.apiKey.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "k1",
    createdAt: NOW,
    lastUsedAt: null,
    lastUsedIp: null,
    revokedAt: null,
    ...data,
  }));
});

describe("key material", () => {
  it("uses dali_pat_ for personal keys and dali_sak_ for service keys, with 256 bits of randomness", () => {
    const p = generateApiKey("personal");
    const s = generateApiKey("service");
    expect(p.raw).toMatch(/^dali_pat_[A-Za-z0-9_-]{43}$/);
    expect(s.raw).toMatch(/^dali_sak_[A-Za-z0-9_-]{43}$/);
    expect(generateApiKey("personal").raw).not.toBe(p.raw);
  });

  it("shows a 13 character prefix and stores the sha256 base64url hash", () => {
    const k = generateApiKey("personal");
    expect(k.prefix).toBe(k.raw.slice(0, 13));
    expect(k.hash).toBe(hashApiKey(k.raw));
    expect(k.hash).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(k.hash).not.toContain(k.raw);
  });

  it("routes by prefix", () => {
    expect(keyKindOf("dali_pat_x")).toBe("personal");
    expect(keyKindOf("dali_sak_x")).toBe("service");
    expect(keyKindOf("Bearer dali_pat_x")).toBeNull();
    expect(keyKindOf("xdali_pat_")).toBeNull();
  });
});

describe("resolveExpiry", () => {
  it("offers 30 and 90 days", async () => {
    expect((await resolveExpiry("30d", NOW))?.getTime()).toBe(NOW.getTime() + 30 * DAY);
    expect((await resolveExpiry("90d", NOW))?.getTime()).toBe(NOW.getTime() + 90 * DAY);
  });

  it("expires at the end of the current term", async () => {
    expect((await resolveExpiry("term", NOW))?.toISOString()).toBe("2027-03-10T00:00:00.000Z");
  });

  it("lasts a year, or never expires", async () => {
    expect((await resolveExpiry("1y", NOW))?.getTime()).toBe(NOW.getTime() + 365 * DAY);
    expect(await resolveExpiry("never", NOW)).toBeNull();
  });

  it("refuses the term choice when there is no current term or it has ended", async () => {
    h.currentTerm.mockResolvedValueOnce(null);
    await expect(resolveExpiry("term", NOW)).rejects.toMatchObject({ status: 400 });
    h.currentTerm.mockResolvedValueOnce({ endDate: new Date("2026-12-01T00:00:00Z") });
    await expect(resolveExpiry("term", NOW)).rejects.toMatchObject({ status: 400 });
  });
});

describe("createApiKey", () => {
  const base = { owner: USER, createdById: "u1", name: "  CI bot ", expiry: "30d" as const, now: NOW };

  it("returns the raw key once and stores only its hash, prefix and read scope by default", async () => {
    const { key, raw } = await createApiKey(base);
    const data = db.apiKey.create.mock.calls[0][0].data;
    expect(raw).toMatch(/^dali_pat_/);
    expect(data).toMatchObject({
      name: "CI bot",
      hash: hashApiKey(raw),
      prefix: raw.slice(0, 13),
      scopes: ["mcp:read"],
      userId: "u1",
      createdById: "u1",
      expiresAt: new Date(NOW.getTime() + 30 * DAY),
    });
    expect(JSON.stringify(data)).not.toContain(raw);
    expect(key).toMatchObject({ id: "k1", access: "read", status: "active", prefix: raw.slice(0, 13) });
    expect(JSON.stringify(key)).not.toContain(raw);
  });

  it("grants write only when asked", async () => {
    await createApiKey({ ...base, access: "write" });
    expect(db.apiKey.create.mock.calls[0][0].data.scopes).toEqual(["mcp:read", "mcp:write"]);
  });

  it("never grants an admin scope", async () => {
    await createApiKey({ ...base, access: "write" });
    expect(db.apiKey.create.mock.calls[0][0].data.scopes).not.toContain("mcp:admin");
  });

  it("audits the creation without the key", async () => {
    const { raw } = await createApiKey(base);
    expect(h.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "api_key.create", userId: "u1", targetId: "k1" }),
    );
    expect(JSON.stringify(h.logAuditEvent.mock.calls)).not.toContain(raw);
  });

  it("refuses people who are not members or alumni", async () => {
    h.isLabMemberOrAlum.mockResolvedValue(false);
    await expect(createApiKey(base)).rejects.toMatchObject({ status: 403 });
    expect(db.apiKey.create).not.toHaveBeenCalled();
  });

  it("refuses to create a personal key for someone else", async () => {
    await expect(createApiKey({ ...base, createdById: "u2" })).rejects.toMatchObject({ status: 403 });
  });

  it.each([["", /name/], ["x".repeat(81), /80/]])("refuses the name %j", async (name, message) => {
    await expect(createApiKey({ ...base, name })).rejects.toThrow(message);
  });

  it("refuses an expiry that isn't offered", async () => {
    await expect(createApiKey({ ...base, expiry: "2y" as never })).rejects.toMatchObject({ status: 400 });
  });

  it("refuses 1 year and never for personal keys", async () => {
    await expect(createApiKey({ ...base, expiry: "1y" })).rejects.toMatchObject({ status: 400 });
    await expect(createApiKey({ ...base, expiry: "never" })).rejects.toMatchObject({ status: 400 });
    expect(db.apiKey.create).not.toHaveBeenCalled();
  });

  it("lists the choices per owner kind", () => {
    expect([...PERSONAL_EXPIRY_CHOICES]).toEqual(["30d", "90d", "term"]);
    expect([...SERVICE_EXPIRY_CHOICES]).toEqual(["30d", "90d", "term", "1y", "never"]);
  });

  it(`allows ${MAX_KEYS_PER_OWNER} active keys and refuses another`, async () => {
    db.apiKey.count.mockResolvedValue(MAX_KEYS_PER_OWNER - 1);
    await expect(createApiKey(base)).resolves.toBeTruthy();
    db.apiKey.count.mockResolvedValue(MAX_KEYS_PER_OWNER);
    await expect(createApiKey(base)).rejects.toMatchObject({ status: 409 });
  });

  it("counts only keys that are neither revoked nor expired, under a lock per owner", async () => {
    await createApiKey(base);
    expect(db.apiKey.count).toHaveBeenCalledWith({
      where: { userId: "u1", revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }] },
    });
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  });

  describe("service account keys", () => {
    beforeEach(() => {
      h.isAdmin.mockResolvedValue(true);
      db.serviceAccount.findUnique.mockResolvedValue({ policy: "member_read", disabledAt: null });
    });
    const sa = { ...base, owner: ACCOUNT, createdById: "admin1" };

    it("creates a dali_sak_ key owned by the account", async () => {
      const { raw } = await createApiKey(sa);
      expect(raw).toMatch(/^dali_sak_/);
      expect(db.apiKey.create.mock.calls[0][0].data).toMatchObject({ serviceAccountId: "sa1", createdById: "admin1" });
      expect(db.apiKey.create.mock.calls[0][0].data.userId).toBeUndefined();
    });

    it("is for admins only", async () => {
      h.isAdmin.mockResolvedValue(false);
      await expect(createApiKey(sa)).rejects.toMatchObject({ status: 403 });
    });

    it("refuses an unknown or turned-off account", async () => {
      db.serviceAccount.findUnique.mockResolvedValueOnce(null);
      await expect(createApiKey(sa)).rejects.toMatchObject({ status: 404 });
      db.serviceAccount.findUnique.mockResolvedValueOnce({ policy: "member_read", disabledAt: new Date() });
      await expect(createApiKey(sa)).rejects.toMatchObject({ status: 409 });
    });

    it("allows write keys only on project accounts", async () => {
      await expect(createApiKey({ ...sa, access: "write" })).rejects.toMatchObject({ status: 400 });
      db.serviceAccount.findUnique.mockResolvedValue({ policy: "project", disabledAt: null });
      await expect(createApiKey({ ...sa, access: "write" })).resolves.toBeTruthy();
    });

    it("stores no expiry for a never-expiring key and a year out for 1y", async () => {
      await createApiKey({ ...sa, expiry: "never" });
      expect(db.apiKey.create.mock.calls[0][0].data.expiresAt).toBeNull();
      await createApiKey({ ...sa, expiry: "1y" });
      expect(db.apiKey.create.mock.calls[1][0].data.expiresAt).toEqual(new Date(NOW.getTime() + 365 * DAY));
    });

    it("caps an account at ten active keys", async () => {
      db.apiKey.count.mockResolvedValue(MAX_KEYS_PER_OWNER);
      await expect(createApiKey(sa)).rejects.toMatchObject({ status: 409 });
    });
  });
});

describe("toApiKeyView and listApiKeys", () => {
  const row = {
    id: "k1",
    name: "CI",
    prefix: "dali_pat_abcd",
    scopes: ["mcp:read"],
    createdAt: NOW,
    expiresAt: new Date(NOW.getTime() + DAY),
    lastUsedAt: null,
    lastUsedIp: null,
    revokedAt: null,
    hash: "secret-hash",
  };

  it("reports active, expired and revoked, and never exposes the hash", () => {
    expect(toApiKeyView(row, NOW).status).toBe("active");
    expect(toApiKeyView({ ...row, expiresAt: new Date(NOW.getTime() - 1) }, NOW).status).toBe("expired");
    expect(toApiKeyView({ ...row, revokedAt: NOW }, NOW).status).toBe("revoked");
    expect(toApiKeyView({ ...row, scopes: ["mcp:read", "mcp:write"] }, NOW).access).toBe("write");
    expect(JSON.stringify(toApiKeyView(row, NOW))).not.toContain("secret-hash");
  });

  it("reports a key with no expiry as active", () => {
    const view = toApiKeyView({ ...row, expiresAt: null }, NOW);
    expect(view).toMatchObject({ status: "active", expiresAt: null });
    expect(toApiKeyView({ ...row, expiresAt: null, revokedAt: NOW }, NOW).status).toBe("revoked");
  });

  it("lists an owner's keys newest first", async () => {
    db.apiKey.findMany.mockResolvedValue([row]);
    const keys = await listApiKeys(USER, NOW);
    expect(db.apiKey.findMany).toHaveBeenCalledWith({ where: { userId: "u1" }, orderBy: { createdAt: "desc" } });
    expect(keys).toHaveLength(1);
    expect("hash" in keys[0]!).toBe(false);
  });
});

describe("revokeApiKey", () => {
  beforeEach(() => {
    db.apiKey.updateMany.mockResolvedValue({ count: 1 });
  });

  it("lets the owner revoke a personal key and audits it", async () => {
    db.apiKey.findUnique.mockResolvedValue({ id: "k1", userId: "u1", serviceAccountId: null, revokedAt: null });
    await revokeApiKey({ keyId: "k1", actorUserId: "u1" });
    expect(db.apiKey.updateMany).toHaveBeenCalledWith({ where: { id: "k1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(h.logAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: "api_key.revoke", targetId: "k1", userId: "u1" }));
  });

  it("hides another member's key from a non-admin as not found", async () => {
    db.apiKey.findUnique.mockResolvedValue({ id: "k1", userId: "u2", serviceAccountId: null, revokedAt: null });
    await expect(revokeApiKey({ keyId: "k1", actorUserId: "u1" })).rejects.toMatchObject({ status: 404 });
    expect(db.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it("lets an admin revoke any key", async () => {
    h.isAdmin.mockResolvedValue(true);
    db.apiKey.findUnique.mockResolvedValue({ id: "k1", userId: "u2", serviceAccountId: null, revokedAt: null });
    await revokeApiKey({ keyId: "k1", actorUserId: "admin1" });
    expect(db.apiKey.updateMany).toHaveBeenCalled();
  });

  it("restricts service account keys to admins", async () => {
    db.apiKey.findUnique.mockResolvedValue({ id: "k1", userId: null, serviceAccountId: "sa1", revokedAt: null });
    await expect(revokeApiKey({ keyId: "k1", actorUserId: "u1" })).rejects.toMatchObject({ status: 404 });
  });

  it("does nothing twice", async () => {
    db.apiKey.findUnique.mockResolvedValue({ id: "k1", userId: "u1", serviceAccountId: null, revokedAt: NOW });
    await revokeApiKey({ keyId: "k1", actorUserId: "u1" });
    expect(db.apiKey.updateMany).not.toHaveBeenCalled();
    expect(h.logAuditEvent).not.toHaveBeenCalled();
  });

  it("reports an unknown key as not found", async () => {
    db.apiKey.findUnique.mockResolvedValue(null);
    await expect(revokeApiKey({ keyId: "nope", actorUserId: "u1" })).rejects.toMatchObject({ status: 404 });
  });
});
