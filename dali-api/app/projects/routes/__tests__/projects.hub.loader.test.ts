import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  term: { findMany: vi.fn() },
  project: { findMany: vi.fn() },
  partnerOrg: { findMany: vi.fn() },
  projectTemplate: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn() }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), getUserRoles: vi.fn() }));
vi.mock("~/lib/server-timing", () => ({ timed: (_r: Request, _n: string, fn: () => unknown) => fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn(async () => false) }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => (v ? `signed:${v}` : null)) }));
vi.mock("~/projects/lib/project-cover.server", () => ({
  resolveProjectCover: vi.fn(async (v: string | null) => (v ? `signed:${v}` : null)),
  resolveProjectCoverThumb: vi.fn(async (v: string | null) => (v ? `thumb:${v}` : null)),
}));

import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { currentTerm, getUserRoles } from "~/lib/roles";
import { loader } from "~/projects/routes/projects.hub";

const run = () =>
  loader({ request: new Request("http://localhost/projects"), params: {}, context: {} } as never) as Promise<any>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(null as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: false, isAdmin: false, canViewStaffing: false } as never);
  vi.mocked(currentTerm).mockResolvedValue({ id: "t1", code: "26F" } as never);
  prisma.term.findMany.mockResolvedValue([{ id: "t1", code: "26F" }]);
  prisma.partnerOrg.findMany.mockResolvedValue([]);
  prisma.project.findMany.mockResolvedValue([
    {
      id: "p1",
      name: "Beacon",
      iconEmoji: null,
      status: "Active",
      imageUrl: "uploads/project-images/p1/c.jpg",
      projectTerms: [{ term: { code: "26F", sortKey: 1 } }],
      partners: [],
      showcase: null,
    },
  ]);
});

describe("projects hub loader", () => {
  it("gives each card its cover and the cover's small copy", async () => {
    const data = await run();
    expect(data.rows[0]).toMatchObject({
      imageUrl: "signed:uploads/project-images/p1/c.jpg",
      thumbUrl: "thumb:uploads/project-images/p1/c.jpg",
    });
  });

  it("loads projects, terms and roles while the portal check runs", async () => {
    let releasePortal!: (v: null) => void;
    vi.mocked(redirectToPortalUnlessLabMember).mockReturnValue(
      new Promise((resolve) => (releasePortal = resolve)) as never,
    );
    const pending = run();
    await Promise.resolve();
    expect(prisma.project.findMany).toHaveBeenCalled();
    expect(prisma.term.findMany).toHaveBeenCalled();
    expect(getUserRoles).toHaveBeenCalled();
    releasePortal(null);
    await pending;
  });

  it("sends a non-member to the portal", async () => {
    const portal = new Response(null, { status: 302, headers: { Location: "/portal" } });
    vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(portal as never);
    expect(await run()).toBe(portal);
  });

  it("loads templates only for Core", async () => {
    expect((await run()).projectTemplates).toEqual([]);
    expect(prisma.projectTemplate.findMany).not.toHaveBeenCalled();
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: false, canViewStaffing: true } as never);
    prisma.projectTemplate.findMany.mockResolvedValue([{ id: "tpl" }]);
    expect((await run()).projectTemplates).toEqual([{ id: "tpl" }]);
  });
});
