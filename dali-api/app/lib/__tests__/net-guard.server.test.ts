import { describe, expect, it, vi } from "vitest";
import { BlockedAddressError, createVettedLookup, type AddressResolver } from "~/lib/net-guard.server";

type Callback = (err: Error | null, address: unknown, family?: number) => void;

function lookup(resolve: AddressResolver, options: { all?: boolean } = {}, host = "hooks.example.com") {
  return new Promise<{ err: Error | null; address: unknown; family?: number }>((done) => {
    const cb: Callback = (err, address, family) => done({ err, address, family });
    createVettedLookup(resolve)(host, options as never, cb as never);
  });
}

describe("createVettedLookup", () => {
  it("returns the public address it resolved", async () => {
    const out = await lookup(async () => [{ address: "93.184.216.34", family: 4 }]);
    expect(out).toEqual({ err: null, address: "93.184.216.34", family: 4 });
  });

  it("returns only vetted addresses when the caller asks for all", async () => {
    const out = await lookup(async () => [{ address: "93.184.216.34", family: 4 }], { all: true });
    expect(out.address).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "fe80::1",
    "fec0::1",
    "100::1",
    "fdaa::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "2002:7f00:1::",
    "64:ff9b::7f00:1",
  ])("refuses a host that resolves to %s", async (address) => {
    const out = await lookup(async () => [{ address, family: address.includes(":") ? 6 : 4 }]);
    expect(out.err).toBeInstanceOf(BlockedAddressError);
  });

  it("refuses a host that resolves to a mix of public and private addresses", async () => {
    const out = await lookup(
      async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.5", family: 4 },
      ],
      { all: true },
    );
    expect(out.err).toBeInstanceOf(BlockedAddressError);
  });

  it("checks again on every connection, so a host that turns private after passing once is refused", async () => {
    const resolve = vi
      .fn<AddressResolver>()
      .mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }])
      .mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }]);
    const guarded = createVettedLookup(resolve);
    const run = () =>
      new Promise<Error | null>((done) => guarded("rebind.example.com", {} as never, ((e: Error | null) => done(e)) as never));
    expect(await run()).toBeNull();
    expect(await run()).toBeInstanceOf(BlockedAddressError);
  });

  it("passes a resolver failure through", async () => {
    const out = await lookup(async () => {
      throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    });
    expect(out.err).toMatchObject({ code: "ENOTFOUND" });
  });

  it("refuses a host with no addresses", async () => {
    expect((await lookup(async () => [])).err).toBeInstanceOf(BlockedAddressError);
  });
});
