import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createVettedLookup } from "~/lib/net-guard.server";
import { postJson } from "../http.server";

let server: Server;
let hits: number;
let respond: (res: import("node:http").ServerResponse) => void;

beforeEach(async () => {
  process.env.WEBHOOKS_ALLOW_LOCAL = "1";
  hits = 0;
  respond = (res) => res.writeHead(204).end();
  server = createServer((req, res) => {
    hits += 1;
    req.resume();
    respond(res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterEach(() => {
  delete process.env.WEBHOOKS_ALLOW_LOCAL;
  return new Promise<void>((r) => server.close(() => r()));
});

const url = () => `http://localhost:${(server.address() as AddressInfo).port}/hook`;
const args = { headers: { "Content-Type": "application/json" }, body: "{}" };

describe("postJson", () => {
  it("returns the status and does not follow a redirect", async () => {
    respond = (res) => res.writeHead(307, { Location: "http://localhost:1/other" }).end();
    const out = await postJson({ url: url(), ...args });
    expect(out).toMatchObject({ status: 307, error: null });
    expect(hits).toBe(1);
  });

  it("reports a timeout", async () => {
    respond = () => {};
    const out = await postJson({ url: url(), ...args, timeoutMs: 50 });
    expect(out.status).toBeNull();
    expect(out.error).toMatch(/Timed out/);
  });

  it("refuses to connect to a host the vetted lookup resolves to a private address", async () => {
    delete process.env.WEBHOOKS_ALLOW_LOCAL;
    const lookup = createVettedLookup(async () => [{ address: "127.0.0.1", family: 4 }]);
    const out = await postJson({ url: `https://rebind.example.com:${(server.address() as AddressInfo).port}/hook`, ...args, lookup });
    expect(out.status).toBeNull();
    expect(out.error).toBe("That address isn't reachable from the internet.");
    expect(hits).toBe(0);
  });

  it("reports an unresolvable host with the same message as a blocked one", async () => {
    delete process.env.WEBHOOKS_ALLOW_LOCAL;
    const lookup = createVettedLookup(async () => {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND nope.example.com"), { code: "ENOTFOUND" });
    });
    const out = await postJson({ url: "https://nope.example.com/hook", ...args, lookup });
    expect(out.error).toBe("That address isn't reachable from the internet.");
  });

  it("refuses a private IP literal and an http URL when local hooks are off", async () => {
    delete process.env.WEBHOOKS_ALLOW_LOCAL;
    expect((await postJson({ url: "https://10.0.0.1/hook", ...args })).error).toBeTruthy();
    expect((await postJson({ url: url(), ...args })).error).toMatch(/https/);
    expect(hits).toBe(0);
  });

  it("reports a connection failure", async () => {
    const port = (server.address() as AddressInfo).port;
    await new Promise<void>((r) => server.close(() => r()));
    const out = await postJson({ url: `http://localhost:${port}/hook`, ...args });
    expect(out.status).toBeNull();
    expect(out.error).toBeTruthy();
    server = createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  });
});
