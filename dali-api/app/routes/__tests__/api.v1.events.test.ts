import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ authenticateApiKey: vi.fn(), checkRateLimit: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: { event: { aggregate: vi.fn().mockResolvedValue({ _max: { position: 41n } }) } } }));
vi.mock("~/lib/api-key-auth.server", () => ({ authenticateApiKey: h.authenticateApiKey }));
vi.mock("~/lib/rate-limit", () => ({ checkRateLimit: h.checkRateLimit }));
vi.mock("~/lib/roles", () => ({}));

import { loader } from "../api.v1.events";

const USER = { id: "u1", firstName: "Ada", lastName: "Lovelace", daliEmail: null, dartmouthEmail: null, netId: null };

const get = (query: string) =>
  loader({ request: new Request(`http://x/api/v1/events${query}`, { headers: { Authorization: "Bearer dali_pat_x" } }) } as Parameters<typeof loader>[0]) as Promise<Response>;

beforeEach(() => {
  h.authenticateApiKey.mockResolvedValue({ ok: true, keyId: "k1", keyName: "CI", scopes: ["mcp:read"], user: USER, serviceAccount: null });
  h.checkRateLimit.mockReturnValue(null);
});

describe("GET /api/v1/events input errors", () => {
  it.each([["?after=abc"], ["?after=-1"], ["?after=1&limit=0"], ["?after=1&limit=abc"], ["?after=1&limit=1.5"]])(
    "answers 400 in the error shape for %s",
    async (query) => {
      const res = await get(query);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_request");
    },
  );

  it("returns the current position when after is omitted", async () => {
    const res = await get("");
    expect(await res.json()).toEqual({ events: [], next: "41" });
  });
});
