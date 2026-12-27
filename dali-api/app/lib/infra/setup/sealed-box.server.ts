import { createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, type KeyObject } from "node:crypto";
import { hsalsa, xsalsa20poly1305 } from "@noble/ciphers/salsa";
import { blake2b } from "@noble/hashes/blake2b";

const SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");
const SIGMA = new Uint32Array(new TextEncoder().encode("expand 32-byte k").buffer);

function rawPublic(key: KeyObject): Uint8Array {
  return new Uint8Array(key.export({ format: "der", type: "spki" }).subarray(-32));
}

function rawPrivate(key: KeyObject): Uint8Array {
  return new Uint8Array(key.export({ format: "der", type: "pkcs8" }).subarray(-32));
}

export function importX25519Public(raw: Uint8Array): KeyObject {
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: "der", type: "spki" });
}

export function importX25519Private(raw: Uint8Array): KeyObject {
  return createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, raw]), format: "der", type: "pkcs8" });
}

export function boxSharedKey(privateKey: KeyObject, publicKey: KeyObject): Uint8Array {
  const shared = diffieHellman({ privateKey, publicKey });
  const k = new Uint32Array(new Uint8Array(shared).buffer.slice(0, 32));
  const out = new Uint32Array(8);
  hsalsa(SIGMA, k, new Uint32Array(4), out);
  return new Uint8Array(out.buffer);
}

export function sealNonce(ephemeralPublic: Uint8Array, recipientPublic: Uint8Array): Uint8Array {
  const input = new Uint8Array(64);
  input.set(ephemeralPublic, 0);
  input.set(recipientPublic, 32);
  return blake2b(input, { dkLen: 24 });
}

/** libsodium crypto_box_seal, which GitHub requires for Actions secrets. */
export function sealBox(message: Uint8Array, recipientPublicKey: Uint8Array): Uint8Array {
  if (recipientPublicKey.length !== 32) throw new Error("Public key must be 32 bytes");
  const ephemeral = generateKeyPairSync("x25519");
  const ephemeralPublic = rawPublic(ephemeral.publicKey);
  const key = boxSharedKey(ephemeral.privateKey, importX25519Public(recipientPublicKey));
  const nonce = sealNonce(ephemeralPublic, recipientPublicKey);
  const sealed = xsalsa20poly1305(key, nonce).encrypt(message);
  const out = new Uint8Array(32 + sealed.length);
  out.set(ephemeralPublic, 0);
  out.set(sealed, 32);
  return out;
}

export function sealSecretForGitHub(value: string, base64PublicKey: string): string {
  const sealed = sealBox(new TextEncoder().encode(value), new Uint8Array(Buffer.from(base64PublicKey, "base64")));
  return Buffer.from(sealed).toString("base64");
}

export { rawPublic, rawPrivate };
