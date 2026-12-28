import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    user: { findMany: vi.fn().mockResolvedValue([]) },
    domain: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([{ id: "d1", displayName: "UIUX" }]) },
    groupDefinition: {
      findMany: vi.fn().mockResolvedValue([{ id: "g1", name: "Crew", staticMemberIds: ["a", "b"] }]),
    },
    project: { findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn().mockResolvedValue({ ok: true, user: { sub: "viewer" } }),
  redirectToPortalUnlessLabMember: vi.fn().mockResolvedValue(null),
}));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn().mockResolvedValue(false),
  isAdmin: vi.fn().mockResolvedValue(false),
  isLabMember: vi.fn(),
  isCurrentMember: vi.fn().mockResolvedValue(true),
}));
vi.mock("~/mentorship/lib/warnings.server", () => ({ openWarningMemberIds: vi.fn(async () => []), warningsEnabledFor: vi.fn(async () => false) }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/members/lib/membership.server", () => ({
  createOrPromoteMember: vi.fn(),
  MemberInputError: class extends Error {},
  PROFILE_TEXT_FIELDS: [],
}));

import { prisma } from "~/lib/db.server";
import { isAdmin, isCore, isCurrentMember } from "~/lib/roles";
import { handle, loader } from "~/members/routes/members";

describe("members loader", () => {
  it("leaves the Legacy history bucket out of the Domain filter", async () => {
    await loader({ request: new Request("http://x/members") } as never);
    const args = vi.mocked(prisma.user.findMany).mock.calls[0][0] as {
      select: { domainEligibilities: { where: unknown } };
    };
    expect(args.select.domainEligibilities.where).toEqual({ domainId: { not: "domain_legacy" } });
  });

  it("keeps the group list from people who cannot manage groups", async () => {
    const data = (await loader({ request: new Request("http://x/members") } as never)) as { groups: unknown };
    expect(data.groups).toEqual([]);
  });

  it("offers only hand-made, unarchived static groups to the bulk bar", async () => {
    vi.mocked(isCore).mockResolvedValueOnce(true);
    const data = (await loader({ request: new Request("http://x/members") } as never)) as {
      groups: unknown;
    };
    expect(vi.mocked(prisma.groupDefinition.findMany).mock.calls.at(-1)?.[0]).toMatchObject({
      where: { type: "Static", systemKey: null, archivedAt: null },
    });
    expect(data.groups).toEqual([{ id: "g1", name: "Crew", memberCount: 2 }]);
  });

  it("sends domains only to Core", async () => {
    const asMember = (await loader({ request: new Request("http://x/members") } as never)) as { domains: unknown };
    expect(asMember.domains).toEqual([]);
    vi.mocked(isCore).mockResolvedValueOnce(true);
    const asCore = (await loader({ request: new Request("http://x/members") } as never)) as { domains: unknown };
    expect(asCore.domains).toEqual([{ id: "d1", name: "UIUX" }]);
  });

  it("offers the Groups tab to current members, not to the alumni view", async () => {
    const load = async () => (await loader({ request: new Request("http://x/members") } as never)) as { canOpenGroups: boolean };
    const current = await load();
    expect(current.canOpenGroups).toBe(true);
    expect(handle.breadcrumbTrail(current)?.map((c) => c.label)).toEqual(["People", "Directory"]);
    vi.mocked(isCurrentMember).mockResolvedValueOnce(false);
    const alum = await load();
    expect(alum.canOpenGroups).toBe(false);
    expect(handle.breadcrumbTrail(alum)).toBeNull();
  });

  it("offers the Core title and domain lead bulk actions to Admins only", async () => {
    vi.mocked(isCore).mockResolvedValueOnce(true);
    const asCore = (await loader({ request: new Request("http://x/members") } as never)) as { canGrantRoles: boolean };
    expect(asCore.canGrantRoles).toBe(false);
    vi.mocked(isAdmin).mockResolvedValueOnce(true);
    const asAdmin = (await loader({ request: new Request("http://x/members") } as never)) as { canGrantRoles: boolean };
    expect(asAdmin.canGrantRoles).toBe(true);
  });
});
