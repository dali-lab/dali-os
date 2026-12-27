import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// The token functions only read process.env at call time, so setting the secret
// per-test is enough. prisma is mocked away since these tests exercise the pure
// sign/verify crypto, not ensure/rotate.
const db = vi.hoisted(() => ({ user: { update: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { logAuditEvent } from "~/lib/audit";
import {
  signWalletToken,
  verifyWalletToken,
  memberIdFromToken,
  walletTokensConfigured,
  rotateWalletSecret,
} from "~/wallet/lib/wallet-token.server";

const GLOBAL = "test-wallet-global-secret";
const MEMBER = "member-secret-abc";

beforeEach(() => {
  process.env.WALLET_PASS_SECRET = GLOBAL;
});
afterEach(() => {
  delete process.env.WALLET_PASS_SECRET;
});

describe("wallet-token", () => {
  it("round-trips a signed token back to its memberId", () => {
    const token = signWalletToken("u1", MEMBER);
    expect(memberIdFromToken(token)).toBe("u1");
    expect(verifyWalletToken(token, MEMBER)).toEqual({ ok: true, memberId: "u1" });
  });

  it("rejects a tampered signature", () => {
    const token = signWalletToken("u1", MEMBER);
    const flipped = token.slice(0, -1) + (token.at(-1) === "A" ? "B" : "A");
    expect(verifyWalletToken(flipped, MEMBER)).toEqual({ ok: false });
  });

  it("rejects verification with the wrong per-member secret (revocation)", () => {
    const token = signWalletToken("u1", MEMBER);
    // Rotating the member's secret is exactly this: the old token no longer
    // verifies against the new secret.
    expect(verifyWalletToken(token, "rotated-new-secret")).toEqual({ ok: false });
  });

  it("rejects verification when the global secret has changed", () => {
    const token = signWalletToken("u1", MEMBER);
    process.env.WALLET_PASS_SECRET = "a-different-global-secret";
    expect(verifyWalletToken(token, MEMBER)).toEqual({ ok: false });
  });

  it("rejects a null member secret (no pass / revoked to nothing)", () => {
    const token = signWalletToken("u1", MEMBER);
    expect(verifyWalletToken(token, null)).toEqual({ ok: false });
  });

  it("rejects a structurally malformed token", () => {
    expect(verifyWalletToken("not-a-token", MEMBER)).toEqual({ ok: false });
    expect(verifyWalletToken("v1.u1", MEMBER)).toEqual({ ok: false });
    expect(memberIdFromToken("garbage")).toBeNull();
    expect(memberIdFromToken("v2.u1.sig")).toBeNull();
  });

  it("is disabled (and never verifies) without a global secret", () => {
    // Sign while configured, then unset the secret.
    const token = signWalletToken("u1", MEMBER);
    delete process.env.WALLET_PASS_SECRET;
    expect(walletTokensConfigured()).toBe(false);
    expect(verifyWalletToken(token, MEMBER)).toEqual({ ok: false });
  });
});

describe("rotateWalletSecret", () => {
  it("stores a fresh secret and audits who rotated it, without the secret", async () => {
    const request = new Request("http://x/");
    await rotateWalletSecret("u1", { actorId: "core1", request });
    const secret = db.user.update.mock.calls[0][0].data.walletPassSecret;
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { walletPassSecret: expect.any(String) } });
    expect(logAuditEvent).toHaveBeenCalledWith({ action: "wallet.secret.rotate", userId: "core1", targetId: "u1", request });
    expect(JSON.stringify(vi.mocked(logAuditEvent).mock.calls)).not.toContain(secret);
  });

  it("audits nothing when the update throws", async () => {
    db.user.update.mockRejectedValueOnce(new Error("down"));
    vi.mocked(logAuditEvent).mockClear();
    await expect(rotateWalletSecret("u1", { actorId: "u1" })).rejects.toThrow("down");
    expect(logAuditEvent).not.toHaveBeenCalled();
  });
});
