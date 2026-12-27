import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { domain: { findMany: vi.fn() }, domainLeadAssignment: { findMany: vi.fn(), findFirst: vi.fn() }, resourcesPage: { findFirst: vi.fn() } },
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), isCore: vi.fn(), isCurrentMember: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectPartnerToPortal: vi.fn(), isLabMemberSession: vi.fn(async () => true) }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm, isCore, isCurrentMember } from "~/lib/roles";
import { LAB_WIDE_HUB, checkHubMove, hubDomainOptions, loadHubAccess, resourcesViewer } from "../resources.server";

const db = vi.mocked(prisma, true);
const row = (id: string, displayName: string, hub: boolean) => ({ id, displayName, resourcesPage: hub ? { id: `p-${id}` } : null });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(currentTerm).mockResolvedValue({ id: "t1" } as any);
});

describe("hubDomainOptions", () => {
  it("offers Core Lab-wide first, then every active domain, flagging the ones that already have a hub", async () => {
    db.domain.findMany.mockResolvedValue([row("d1", "Design", true), row("d2", "Fullstack", false)] as any);
    expect(await hubDomainOptions("u1", true)).toEqual([
      { id: LAB_WIDE_HUB, name: "Lab-wide", taken: false },
      { id: "d1", name: "Design", taken: true },
      { id: "d2", name: "Fullstack", taken: false },
    ]);
    expect(db.domain.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { active: true, isSystem: false } }));
    expect(db.domainLeadAssignment.findMany).not.toHaveBeenCalled();
  });

  it("limits a lead to the domains they lead this term", async () => {
    db.domainLeadAssignment.findMany.mockResolvedValue([{ domainId: "d2" }] as any);
    db.domain.findMany.mockResolvedValue([row("d2", "Fullstack", false)] as any);
    expect(await hubDomainOptions("u1", false)).toEqual([{ id: "d2", name: "Fullstack", taken: false }]);
    expect(db.domainLeadAssignment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u1", termId: "t1" } }));
    expect(db.domain.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { active: true, isSystem: false, id: { in: ["d2"] } } }));
  });

  it("never offers Lab-wide to a lead who isn't Core", async () => {
    db.domainLeadAssignment.findMany.mockResolvedValue([{ domainId: "d2" }] as any);
    db.domain.findMany.mockResolvedValue([row("d2", "Fullstack", false)] as any);
    expect((await hubDomainOptions("u1", false)).map((o) => o.id)).not.toContain(LAB_WIDE_HUB);
  });

  it("offers nothing to someone who leads no domain", async () => {
    db.domainLeadAssignment.findMany.mockResolvedValue([]);
    expect(await hubDomainOptions("u1", false)).toEqual([]);
    expect(db.domain.findMany).not.toHaveBeenCalled();
  });
});

describe("checkHubMove", () => {
  beforeEach(() => db.domain.findMany.mockResolvedValue([row("d1", "Design", true), row("d2", "Fullstack", false)] as any));

  it("lets Core move a hub to a free domain or make it lab-wide", async () => {
    expect(await checkHubMove("u1", true, "d2")).toEqual({ domainId: "d2" });
    expect(await checkHubMove("u1", true, LAB_WIDE_HUB)).toEqual({ domainId: null });
  });

  it("answers 409 for a domain that already has a hub", async () => {
    expect(await checkHubMove("u1", true, "d1")).toEqual({ error: "That domain already has a hub.", status: 409 });
  });

  it("answers 403 for a domain the caller can't pick", async () => {
    db.domainLeadAssignment.findMany.mockResolvedValue([{ domainId: "d2" }] as any);
    db.domain.findMany.mockResolvedValue([row("d2", "Fullstack", false)] as any);
    expect(await checkHubMove("u1", false, "d9")).toMatchObject({ status: 403 });
    expect(await checkHubMove("u1", false, LAB_WIDE_HUB)).toMatchObject({ status: 403 });
    expect(await checkHubMove("u1", false, "d2")).toEqual({ domainId: "d2" });
  });
});

describe("resourcesViewer", () => {
  const set = (member: boolean, core: boolean) => {
    vi.mocked(isCurrentMember).mockResolvedValue(member);
    vi.mocked(isCore).mockResolvedValue(core);
  };

  it("admits a current member", async () => {
    set(true, false);
    expect(await resourcesViewer("u1")).toEqual({ core: false });
  });

  it("admits Core who is not a lab member", async () => {
    set(false, true);
    expect(await resourcesViewer("u1")).toEqual({ core: true });
  });

  it("turns away someone who is neither a current member nor Core", async () => {
    set(false, false);
    expect(await resourcesViewer("u1")).toBeNull();
  });
});

describe("loadHubAccess", () => {
  const hub = (over = {}) => ({ id: "h1", title: "Design", coverUrl: null, publishedAt: new Date(0), domainId: "d1", createdById: "x", domain: { displayName: "Design" }, ...over });
  const viewer = (core = false, member = true) => {
    vi.mocked(isCurrentMember).mockResolvedValue(member);
    vi.mocked(isCore).mockResolvedValue(core);
  };

  it("is null without a hubId or domainId, without querying", async () => {
    viewer();
    expect(await loadHubAccess("u1", {})).toBeNull();
    expect(db.resourcesPage.findFirst).not.toHaveBeenCalled();
  });

  it("is null when the flag is off or the caller is not a member", async () => {
    viewer(false, false);
    expect(await loadHubAccess("u1", { hubId: "h1" })).toBeNull();
    expect(db.resourcesPage.findFirst).not.toHaveBeenCalled();
  });

  it("is null for a missing hub, and looks a hub up by domain", async () => {
    viewer();
    db.resourcesPage.findFirst.mockResolvedValue(null);
    expect(await loadHubAccess("u1", { domainId: "d1" })).toBeNull();
    expect(db.resourcesPage.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { domainId: "d1" } }));
  });

  it("hides a draft from a member who cannot edit it", async () => {
    viewer();
    db.resourcesPage.findFirst.mockResolvedValue(hub({ publishedAt: null }) as any);
    db.domainLeadAssignment.findFirst.mockResolvedValue(null);
    vi.mocked(currentTerm).mockResolvedValue({ id: "t1" } as any);
    expect(await loadHubAccess("u1", { hubId: "h1" })).toBeNull();
  });

  it("shows a published hub read-only to a member", async () => {
    viewer();
    db.resourcesPage.findFirst.mockResolvedValue(hub() as any);
    db.domainLeadAssignment.findFirst.mockResolvedValue(null);
    db.domainLeadAssignment.findMany.mockResolvedValue([]);
    vi.mocked(currentTerm).mockResolvedValue({ id: "t1" } as any);
    expect(await loadHubAccess("u1", { hubId: "h1" })).toMatchObject({ canEdit: false, core: false, viewerId: "u1" });
  });

  it("lets a lead of the domain edit, even a draft", async () => {
    viewer();
    db.resourcesPage.findFirst.mockResolvedValue(hub({ publishedAt: null }) as any);
    db.domainLeadAssignment.findFirst.mockResolvedValue({ id: "a1" } as any);
    db.domainLeadAssignment.findMany.mockResolvedValue([{ domainId: "d1" }] as any);
    vi.mocked(currentTerm).mockResolvedValue({ id: "t1" } as any);
    expect(await loadHubAccess("u1", { hubId: "h1" })).toMatchObject({ canEdit: true });
  });

  it("lets Core edit any hub", async () => {
    viewer(true);
    db.resourcesPage.findFirst.mockResolvedValue(hub({ publishedAt: null }) as any);
    expect(await loadHubAccess("u1", { hubId: "h1" })).toMatchObject({ canEdit: true, core: true });
  });
});
