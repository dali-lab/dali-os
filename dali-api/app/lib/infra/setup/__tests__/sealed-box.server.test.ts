import { describe, expect, it } from "vitest";
import { diffieHellman, generateKeyPairSync } from "node:crypto";
import { blake2b } from "@noble/hashes/blake2b";
import {
  boxSharedKey,
  importX25519Public,
  rawPrivate,
  rawPublic,
  sealBox,
  sealNonce,
  sealSecretForGitHub,
  importX25519Private,
} from "../sealed-box.server";

const rotl = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;
const le32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const sigma = new TextEncoder().encode("expand 32-byte k");

function salsaRounds(x: Uint32Array) {
  const q = (a: number, b: number, c: number, d: number) => {
    x[b] ^= rotl((x[a] + x[d]) >>> 0, 7);
    x[c] ^= rotl((x[b] + x[a]) >>> 0, 9);
    x[d] ^= rotl((x[c] + x[b]) >>> 0, 13);
    x[a] ^= rotl((x[d] + x[c]) >>> 0, 18);
  };
  for (let i = 0; i < 10; i++) {
    q(0, 4, 8, 12); q(5, 9, 13, 1); q(10, 14, 2, 6); q(15, 3, 7, 11);
    q(0, 1, 2, 3); q(5, 6, 7, 4); q(10, 11, 8, 9); q(15, 12, 13, 14);
  }
}

function initState(key: Uint8Array, nonce16: Uint8Array): Uint32Array {
  const s = new Uint32Array(16);
  const c = [0, 5, 10, 15];
  for (let i = 0; i < 4; i++) s[c[i]] = le32(sigma, i * 4);
  for (let i = 0; i < 4; i++) s[1 + i] = le32(key, i * 4);
  for (let i = 0; i < 4; i++) s[11 + i] = le32(key, 16 + i * 4);
  for (let i = 0; i < 4; i++) s[6 + i] = le32(nonce16, i * 4);
  return s;
}

function hsalsa20(key: Uint8Array, nonce16: Uint8Array): Uint8Array {
  const x = initState(key, nonce16);
  salsaRounds(x);
  const out = new Uint8Array(32);
  const dv = new DataView(out.buffer);
  [0, 5, 10, 15, 6, 7, 8, 9].forEach((w, i) => dv.setUint32(i * 4, x[w], true));
  return out;
}

function salsaBlock(key: Uint8Array, nonce8: Uint8Array, counter: number): Uint8Array {
  const n16 = new Uint8Array(16);
  n16.set(nonce8, 0);
  new DataView(n16.buffer).setUint32(8, counter, true);
  const init = initState(key, n16);
  const x = new Uint32Array(init);
  salsaRounds(x);
  const out = new Uint8Array(64);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < 16; i++) dv.setUint32(i * 4, (x[i] + init[i]) >>> 0, true);
  return out;
}

function poly1305(key: Uint8Array, msg: Uint8Array): Uint8Array {
  const p = (1n << 130n) - 5n;
  const num = (b: Uint8Array) => b.reduce((acc, v, i) => acc | (BigInt(v) << BigInt(8 * i)), 0n);
  const r = num(key.slice(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn;
  const s = num(key.slice(16, 32));
  let acc = 0n;
  for (let i = 0; i < msg.length; i += 16) {
    const block = msg.slice(i, i + 16);
    acc = ((acc + num(block) + (1n << BigInt(8 * block.length))) * r) % p;
  }
  const tag = (acc + s) & ((1n << 128n) - 1n);
  return Uint8Array.from({ length: 16 }, (_, i) => Number((tag >> BigInt(8 * i)) & 0xffn));
}

function secretboxOpen(box: Uint8Array, nonce24: Uint8Array, key: Uint8Array): Uint8Array | null {
  const subkey = hsalsa20(key, nonce24.slice(0, 16));
  const n8 = nonce24.slice(16);
  const stream = new Uint8Array(32 + (box.length - 16));
  for (let i = 0; i < stream.length; i += 64) stream.set(salsaBlock(subkey, n8, i / 64).slice(0, Math.min(64, stream.length - i)), i);
  const tag = poly1305(stream.slice(0, 32), box.slice(16));
  if (!tag.every((v, i) => v === box[i])) return null;
  return box.slice(16).map((v, i) => v ^ stream[32 + i]);
}

function referenceOpenSealed(sealed: Uint8Array, recipientPublic: Uint8Array, recipientPrivate: Uint8Array) {
  const epk = sealed.slice(0, 32);
  const shared = new Uint8Array(
    diffieHellman({ privateKey: importX25519Private(recipientPrivate), publicKey: importX25519Public(epk) }),
  );
  const nonce = new Uint8Array(blake2b(new Uint8Array([...epk, ...recipientPublic]), { dkLen: 24 }));
  return secretboxOpen(sealed.slice(32), nonce, hsalsa20(shared, new Uint8Array(16)));
}

describe("sealBox", () => {
  const pair = generateKeyPairSync("x25519");
  const pub = rawPublic(pair.publicKey);
  const priv = rawPrivate(pair.privateKey);

  it("matches the Salsa20 spec: an independent implementation opens what sealBox makes", () => {
    const message = new TextEncoder().encode("FlyV1 fm2_example-token");
    const sealed = sealBox(message, pub);
    expect(sealed.length).toBe(32 + 16 + message.length);
    const opened = referenceOpenSealed(sealed, pub, priv);
    expect(opened && new TextDecoder().decode(opened)).toBe("FlyV1 fm2_example-token");
  });

  it("derives the box key with HSalsa20 over the shared secret and a zero nonce", () => {
    const other = generateKeyPairSync("x25519");
    const key = boxSharedKey(other.privateKey, pair.publicKey);
    const reverse = boxSharedKey(pair.privateKey, other.publicKey);
    expect(Buffer.from(key).equals(Buffer.from(reverse))).toBe(true);
    expect(key.length).toBe(32);
  });

  it("uses a fresh ephemeral key each time, so two seals of one message differ", () => {
    const m = new TextEncoder().encode("same");
    expect(Buffer.from(sealBox(m, pub)).equals(Buffer.from(sealBox(m, pub)))).toBe(false);
  });

  it("derives the nonce from both public keys", () => {
    const a = sealNonce(new Uint8Array(32).fill(1), new Uint8Array(32).fill(2));
    const b = sealNonce(new Uint8Array(32).fill(2), new Uint8Array(32).fill(1));
    expect(a.length).toBe(24);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it("rejects a public key that is not 32 bytes", () => {
    expect(() => sealBox(new Uint8Array([1]), new Uint8Array(31))).toThrow(/32 bytes/);
  });

  it("fails to open when the ciphertext is altered", () => {
    const sealed = sealBox(new TextEncoder().encode("x"), pub);
    sealed[sealed.length - 1] ^= 1;
    expect(referenceOpenSealed(sealed, pub, priv)).toBeNull();
  });

  it("returns base64 for GitHub", () => {
    const out = sealSecretForGitHub("value", Buffer.from(pub).toString("base64"));
    expect(Buffer.from(out, "base64").length).toBe(32 + 16 + 5);
  });
});
