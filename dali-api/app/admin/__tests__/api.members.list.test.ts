import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ user: { findMany: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(async () => ({ ok: true, user: { sub: "u1" } })),
  forbidden: () => new Response(null, { status: 403 }),
}));
vi.mock("~/lib/roles", () => ({
  isAdmin: vi.fn(async () => false),
  isCore: vi.fn(),
  isDomainLead: vi.fn(async () => false),
  isAdminViaEnv: () => false,
  currentTermMemberWhere: vi.fn(async () => ({ current: true })),
}));
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));

import { isCore } from "~/lib/roles";
import { loader } from "~/admin/routes/api.members";

const get = () => loader({ request: new Request("http://localhost/api/members?scope=current") } as never) as Promise<Response>;

beforeEach(() => {
  vi.mocked(isCore).mockResolvedValue(true);
  db.user.findMany.mockReset().mockResolvedValue([
    { id: "m1", firstName: "Ada", lastName: "Lovelace", daliEmail: null, photoUrl: "uploads/ada", adminMembership: null, coreAssignments: [], domainLeadAssignmentsAsUser: [] },
  ]);
});

describe("GET /api/members", () => {
  it("lists current members with photos for the roster pickers", async () => {
    const [ada] = await (await get()).json();
    expect(ada).toMatchObject({ id: "m1", firstName: "Ada", photoUrl: "signed:uploads/ada" });
    expect(db.user.findMany.mock.calls[0][0].where).toEqual({ current: true });
  });

  it("refuses anyone who isn't Core, Admin or a domain lead", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await get()).status).toBe(403);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});
