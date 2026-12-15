import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/hiring/lib/waitlist.server", () => ({ listActiveWaitlistEntries: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { listActiveWaitlistEntries } from "~/hiring/lib/waitlist.server";
import { loader } from "~/hiring/routes/api.waitlist";

const call = async () => {
  const res = (await loader({ request: new Request("http://localhost/api/waitlist"), params: {}, context: {} } as any)) as Response;
  return { status: res.status, body: (await res.json()) as any };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
  vi.mocked(listActiveWaitlistEntries).mockResolvedValue([
    { id: "w1", cycle: { applicants: "Students" } },
    { id: "w2", cycle: { applicants: "LabMembers" } },
  ] as any);
});

describe("GET /api/waitlist", () => {
  it("leaves Lab members cycle entries out for Core who are not Admin", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: false } as any);
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body.entries.map((e: any) => e.id)).toEqual(["w1"]);
  });

  it("shows every entry to an Admin", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: true } as any);
    expect((await call()).body.entries.map((e: any) => e.id)).toEqual(["w1", "w2"]);
  });

  it("refuses people who are not Core", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isAdmin: false } as any);
    expect((await call()).status).toBe(403);
    expect(listActiveWaitlistEntries).not.toHaveBeenCalled();
  });
});
