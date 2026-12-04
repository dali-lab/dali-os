// AES-256-GCM encryption for secrets at rest. Each box is keyed by a named env var holding a 32-byte
// key as 64-char hex or base64. Values are stored as "v1:<iv b64>:<tag b64>:<ct b64>", a
// self-describing format with a unique IV per value. Server-only (.server.ts) so node:crypto never
// reaches the client bundle.

import crypto from "node:crypto";
import { getEnv, type EnvName } from "~/lib/env.server";

const PREFIX = "v1";

export type SecretBox = {
  configured(): boolean;
  encrypt(plaintext: string): string;
  decrypt(encoded: string): string;
};

export function createSecretBox(keyName: EnvName): SecretBox {
  function key(): Buffer {
    const raw = getEnv()[keyName];
    if (!raw) throw new Error(`${keyName} is not set`);
    const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (buf.length !== 32) {
      throw new Error(`${keyName} must decode to 32 bytes (64 hex chars or base64)`);
    }
    return buf;
  }

  return {
    configured() {
      try {
        key();
        return true;
      } catch {
        return false;
      }
    },
    encrypt(plaintext) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
      const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return [PREFIX, iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
    },
    decrypt(encoded) {
      const parts = encoded.split(":");
      if (parts.length !== 4 || parts[0] !== PREFIX) {
        throw new Error("malformed encrypted secret");
      }
      const [, ivB64, tagB64, ctB64] = parts;
      const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB64, "base64"));
      decipher.setAuthTag(Buffer.from(tagB64, "base64"));
      const pt = Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]);
      return pt.toString("utf8");
    },
  };
}

const infraBox = createSecretBox("INFRA_SECRET_KEY");

export const infraCryptoConfigured = infraBox.configured;
export const encryptSecret = infraBox.encrypt;
export const decryptSecret = infraBox.decrypt;
