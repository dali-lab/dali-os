import { lookup as dnsLookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import { isIP } from "node:net";

function privateV4(parts: number[]): boolean {
  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

function parseV6(ip: string): number[] | null {
  let text = ip;
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    text = text.slice(0, dotted.index) + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

const embeddedV4 = (hi: number, lo: number) => privateV4([hi >> 8, hi & 255, lo >> 8, lo & 255]);

/** Whether an IP literal is loopback, private, link-local, carrier-grade NAT, multicast or otherwise not a public address. */
export function isPrivateAddress(input: string): boolean {
  const ip = input.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const kind = isIP(ip);
  if (kind === 4) return privateV4(ip.split(".").map(Number));
  if (kind !== 6) return true;
  const g = parseV6(ip);
  if (!g) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || g5 === 0)) return embeddedV4(g6, g7);
  if (g0 === 0x64 && g1 === 0xff9b) return g2 === 1 || (g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && embeddedV4(g6, g7));
  if (g0 === 0x2002) return embeddedV4(g1, g2);
  if (g0 === 0x2001 && (g1 === 0 || g1 === 0xdb8)) return true;
  if (g0 === 0x100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  return (g0 & 0xfe00) === 0xfc00 || (g0 & 0xffc0) === 0xfe80 || (g0 & 0xffc0) === 0xfec0 || (g0 & 0xff00) === 0xff00;
}

export type ResolvedAddress = { address: string; family: number };
export type AddressResolver = (host: string) => Promise<ResolvedAddress[]>;

const resolveAll: AddressResolver = (host) => dnsLookup(host, { all: true });

export class BlockedAddressError extends Error {
  code = "EBLOCKEDADDRESS";
  constructor(host: string) {
    super(`${host} resolves to a private or unresolvable address`);
  }
}

/**
 * A socket `lookup` that resolves the host on every connection, refuses private addresses, and returns
 * only the vetted ones, so the connection goes to an address that was checked (no rebinding gap).
 */
export function createVettedLookup(resolve: AddressResolver = resolveAll): LookupFunction {
  return (host, options, callback) => {
    resolve(host).then(
      (all) => {
        const vetted = all.filter((a) => !isPrivateAddress(a.address));
        if (vetted.length === 0 || vetted.length !== all.length) {
          callback(new BlockedAddressError(host), "", 4);
          return;
        }
        if (options.all) {
          (callback as unknown as (e: null, a: ResolvedAddress[]) => void)(null, vetted);
          return;
        }
        callback(null, vetted[0].address, vetted[0].family);
      },
      (err: NodeJS.ErrnoException) => callback(err, "", 4),
    );
  };
}
