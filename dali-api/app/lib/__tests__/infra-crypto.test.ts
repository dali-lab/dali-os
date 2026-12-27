import { describe, it, expect, beforeAll } from "vitest";

import {
  encryptSecret,
  decryptSecret,
  infraCryptoConfigured,
} from "~/lib/infra/crypto.server";

// AES-256-GCM at-rest encryption for Fly tokens. A 32-byte key as 64 hex chars.
beforeAll(() => {
  process.env.INFRA_SECRET_KEY = "a".repeat(64);
});

describe("infra token crypto", () => {
  it("reports configured with a valid 32-byte key", () => {
    expect(infraCryptoConfigured()).toBe(true);
  });

  it("round-trips a token and never stores it in the clear", () => {
    const plain = "FlyV1 fm2_pretend_token_value";
    const enc = encryptSecret(plain);
    expect(enc.startsWith("v1:")).toBe(true);
    expect(enc).not.toContain(plain);
    expect(decryptSecret(enc)).toBe(plain);
  });

  it("uses a fresh IV per call (ciphertext differs for equal input)", () => {
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
  });

  it("rejects tampered ciphertext (GCM auth tag)", () => {
    const enc = encryptSecret("secret");
    const parts = enc.split(":");
    parts[3] = Buffer.from("tampered-bytes").toString("base64");
    expect(() => decryptSecret(parts.join(":"))).toThrow();
  });

  it("rejects a malformed payload", () => {
    expect(() => decryptSecret("not-a-valid-blob")).toThrow();
  });
});

describe("createSecretBox", () => {
  it("keys each box by its own env var", async () => {
    const { createSecretBox } = await import("~/lib/infra/crypto.server");
    const box = createSecretBox("WEBHOOK_SECRET_KEY");
    delete process.env.WEBHOOK_SECRET_KEY;
    expect(box.configured()).toBe(false);
    expect(() => box.encrypt("x")).toThrow(/WEBHOOK_SECRET_KEY is not set/);
    process.env.WEBHOOK_SECRET_KEY = "c".repeat(64);
    expect(box.configured()).toBe(true);
    const enc = box.encrypt("whsec_x");
    expect(box.decrypt(enc)).toBe("whsec_x");
    expect(() => decryptSecret(enc)).toThrow();
    process.env.WEBHOOK_SECRET_KEY = "short";
    expect(box.configured()).toBe(false);
    delete process.env.WEBHOOK_SECRET_KEY;
  });
});
