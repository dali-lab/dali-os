import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ user: { findMany: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(async () => ({ ok: true, user: { sub: "u1" } })) }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));

import { isCore } from "~/lib/roles";
import { loader } from "../api.agreements.people";

const get = (q: string) => loader({ request: new Request(`http://localhost/api/agreements/people?q=${q}`) } as never) as Promise<Response>;

beforeEach(() => {
  vi.mocked(isCore).mockResolvedValue(true);
  db.user.findMany.mockReset().mockResolvedValue([
    { id: "u2", firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@example.edu", photoUrl: "uploads/ada" },
  ]);
});

describe("GET /api/agreements/people", () => {
  it("finds people with their email and photo", async () => {
    expect(await (await get("ada")).json()).toEqual({
      results: [{ userId: "u2", name: "Ada Lovelace", email: "ada@example.edu", photoUrl: "signed:uploads/ada" }],
    });
  });

  it("waits for two letters", async () => {
    expect(await (await get("a")).json()).toEqual({ results: [] });
    expect(db.user.findMany).not.toHaveBeenCalled();
  });

  it("is for Core only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await get("ada")).status).toBe(403);
  });
});
