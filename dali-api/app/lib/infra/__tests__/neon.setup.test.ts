import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBranch, getConnectionUri } from "../neon.server";

const fetchMock = vi.fn();
beforeEach(() => {
  process.env.INFRA_NEON_API_KEY = "test-key";
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("createBranch", () => {
  it("creates a named branch with a read-write endpoint", async () => {
    fetchMock.mockResolvedValueOnce(json({ branch: { id: "br-9" }, operations: [{ id: "op1" }] }));
    expect(await createBranch("np-1", "staging")).toEqual({ branchId: "br-9", operations: [{ id: "op1" }] });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://console.neon.tech/api/v2/projects/np-1/branches");
    expect(JSON.parse(init.body)).toEqual({ branch: { name: "staging" }, endpoints: [{ type: "read_write" }] });
  });
});

describe("getConnectionUri", () => {
  it("reads the default branch's database and owner and asks for a direct address", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ branches: [{ id: "br-a" }, { id: "br-main", default: true }] }))
      .mockResolvedValueOnce(json({ databases: [{ name: "neondb", owner_name: "neondb_owner" }] }))
      .mockResolvedValueOnce(json({ uri: "postgres://u:p@h/neondb" }));
    expect(await getConnectionUri("np-1")).toBe("postgres://u:p@h/neondb");
    const last = new URL(fetchMock.mock.calls[2][0] as string);
    expect(last.pathname).toBe("/api/v2/projects/np-1/connection_uri");
    expect(Object.fromEntries(last.searchParams)).toEqual({
      branch_id: "br-main",
      database_name: "neondb",
      role_name: "neondb_owner",
      pooled: "false",
    });
  });

  it("fails plainly when the project has no database", async () => {
    fetchMock.mockResolvedValueOnce(json({ branches: [{ id: "br", default: true }] })).mockResolvedValueOnce(json({ databases: [] }));
    await expect(getConnectionUri("np-1")).rejects.toThrow("no database");
  });
});
