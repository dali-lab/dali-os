import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FlyApiError,
  allocateIp,
  createApp,
  createPlaceholderMachine,
  lookupApp,
  mintDeployToken,
  setSecret,
} from "../fly.server";

const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const body = (i = 0) => JSON.parse((fetchMock.mock.calls[i][1] as RequestInit).body as string);
const url = (i = 0) => fetchMock.mock.calls[i][0] as string;

describe("createApp", () => {
  it("sends name, org_slug and the idempotency key", async () => {
    fetchMock.mockResolvedValueOnce(ok({}, 201));
    await createApp("tok", "trail", "trail-map", "key-1");
    expect(url()).toBe("https://api.machines.dev/v1/apps");
    expect(body()).toEqual({ name: "trail-map", org_slug: "trail", idempotency_key: "key-1" });
  });

  it("omits the key when none is given", async () => {
    fetchMock.mockResolvedValueOnce(ok({}, 201));
    await createApp("tok", "trail", "trail-map");
    expect(body()).toEqual({ name: "trail-map", org_slug: "trail" });
  });
});

describe("lookupApp", () => {
  it("is visible when Fly returns the app", async () => {
    fetchMock.mockResolvedValueOnce(ok({ organization: { slug: "trail" } }));
    expect(await lookupApp("tok", "trail-map")).toEqual({ exists: true, visible: true, orgSlug: "trail" });
  });
  it("treats 404 as free and 403 as taken but hidden", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 })).mockResolvedValueOnce(new Response("", { status: 403 }));
    expect(await lookupApp("tok", "a")).toEqual({ exists: false });
    expect(await lookupApp("tok", "b")).toEqual({ exists: true, visible: false, orgSlug: null });
  });
  it("rethrows other failures", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 500 }));
    await expect(lookupApp("tok", "a")).rejects.toBeInstanceOf(FlyApiError);
  });
});

describe("addresses, secrets and tokens", () => {
  it("allocates an address of the given type", async () => {
    fetchMock.mockResolvedValueOnce(ok({}));
    await allocateIp("tok", "trail-map", "shared_v4");
    expect(url()).toBe("https://api.machines.dev/v1/apps/trail-map/ip_assignments");
    expect(body()).toEqual({ type: "shared_v4" });
  });

  it("sets a secret and returns its version", async () => {
    fetchMock.mockResolvedValueOnce(ok({ version: 3 }, 201));
    expect(await setSecret("tok", "trail-map", "DATABASE_URL", "postgres://x")).toBe(3);
    expect(url()).toBe("https://api.machines.dev/v1/apps/trail-map/secrets/DATABASE_URL");
    expect(body()).toEqual({ value: "postgres://x" });
  });

  it("returns null when Fly gives no version", async () => {
    fetchMock.mockResolvedValueOnce(ok({}, 201));
    expect(await setSecret("tok", "a", "X", "v")).toBeNull();
  });

  it("mints a deploy token from an object or a string reply", async () => {
    fetchMock.mockResolvedValueOnce(ok({ token: "FlyV1 fm2_a" })).mockResolvedValueOnce(ok("FlyV1 fm2_b"));
    expect(await mintDeployToken("tok", "a")).toBe("FlyV1 fm2_a");
    expect(await mintDeployToken("tok", "a")).toBe("FlyV1 fm2_b");
    expect(url()).toBe("https://api.machines.dev/v1/apps/a/deploy_token");
  });

  it("fails when Fly returns no token", async () => {
    fetchMock.mockResolvedValueOnce(ok({}));
    await expect(mintDeployToken("tok", "a")).rejects.toThrow("no deploy token");
  });
});

describe("createPlaceholderMachine", () => {
  it("makes a shared machine in Virginia that stops when idle and wakes on request", async () => {
    fetchMock.mockResolvedValueOnce(ok({}));
    await createPlaceholderMachine("tok", "trail-map", { region: "iad", cpus: 1, memoryMb: 1024, minSecretsVersion: 4 });
    const b = body();
    expect(url()).toBe("https://api.machines.dev/v1/apps/trail-map/machines");
    expect(b.region).toBe("iad");
    expect(b.min_secrets_version).toBe(4);
    expect(b.config.guest).toEqual({ cpu_kind: "shared", cpus: 1, memory_mb: 1024 });
    expect(b.config.services[0]).toMatchObject({ autostop: "stop", autostart: true, min_machines_running: 0 });
  });

  it("leaves out the secrets version when there is none", async () => {
    fetchMock.mockResolvedValueOnce(ok({}));
    await createPlaceholderMachine("tok", "a", { region: "iad", cpus: 1, memoryMb: 512, minSecretsVersion: null });
    expect(body()).not.toHaveProperty("min_secrets_version");
  });
});
