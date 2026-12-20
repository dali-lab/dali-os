import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/resources/lib/resources-page.server", () => ({
  createResourcesPage: vi.fn(),
  updateResourcesPageBanner: vi.fn(),
  setResourcesPagePublished: vi.fn(),
  deleteResourcesPage: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    resourcesPage: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    domainLeadAssignment: { findFirst: vi.fn(), findMany: vi.fn() },
    domain: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), getUserRoles: vi.fn(), isCore: vi.fn(), isCurrentMember: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectPartnerToPortal: vi.fn(), isLabMemberSession: vi.fn(async () => true) }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/components/doc", () => ({ uploadEditorImage: vi.fn() }));

import { updateResourcesPageBanner } from "~/resources/lib/resources-page.server";
import { prisma } from "~/lib/db.server";
import { currentTerm, getUserRoles, isCore, isCurrentMember } from "~/lib/roles";
import { isLabMemberSession, redirectPartnerToPortal, requireAuth } from "~/lib/auth";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { action, loader } from "../resources-layout";

const db = vi.mocked(prisma, true);
const params = { pageId: "p1" };
const page = (over: Record<string, unknown> = {}) => ({
  id: "p1",
  title: "Design",
  description: "Our guides",
  coverUrl: "pattern:petal-ledger?d=frame&c=plum",
  publishedAt: new Date(0),
  domainId: "d1",
  createdById: "u9",
  domain: { displayName: "Design" },
  ...over,
});
const get = () => loader({ request: new Request("http://localhost/resources/p1"), params, context: {} } as never) as Promise<any>;
const post = (fields: Record<string, string>) => {
  const body = new FormData();
  Object.entries(fields).forEach(([k, v]) => body.set(k, v));
  return action({ request: new Request("http://localhost/resources/p1", { method: "POST", body }), params, context: {} } as never) as Promise<any>;
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", email: "ada@example.edu", firstName: "Ada", lastName: "Lovelace" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(redirectPartnerToPortal).mockResolvedValue(null as never);
  vi.mocked(getUserRoles).mockResolvedValue([] as never);
  vi.mocked(isFeatureEnabled).mockResolvedValue(true);
  vi.mocked(isCurrentMember).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(currentTerm).mockResolvedValue({ id: "t1" } as never);
  db.domainLeadAssignment.findFirst.mockResolvedValue(null);
  db.domainLeadAssignment.findMany.mockResolvedValue([] as never);
  db.domain.findMany.mockResolvedValue([] as never);
  db.resourcesPage.findUnique.mockResolvedValue(page() as never);
});

describe("loader", () => {
  it("hands the hub page the hub's title, description, cover, domain and whether the viewer can edit", async () => {
    expect(await get()).toEqual({
      hub: { id: "p1", title: "Design", description: "Our guides", coverUrl: "pattern:petal-ledger?d=frame&c=plum", published: true, domainName: "Design", domainId: "d1" },
      canEdit: false,
      domains: null,
    });
    expect(db.domain.findMany).not.toHaveBeenCalled();
  });

  it("offers Core every domain and lab-wide, with the hub's own domain free to keep", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    db.domain.findMany.mockResolvedValue([
      { id: "d1", displayName: "Design", resourcesPage: { id: "p1" } },
      { id: "d2", displayName: "Dev", resourcesPage: { id: "p2" } },
      { id: "d3", displayName: "Product", resourcesPage: null },
    ] as never);
    expect((await get()).domains).toEqual([
      { id: "lab-wide", name: "Lab-wide", taken: false },
      { id: "d1", name: "Design", taken: false },
      { id: "d2", name: "Dev", taken: true },
      { id: "d3", name: "Product", taken: false },
    ]);
  });

  it("offers no domain picker to an editor who can't pick the hub's current domain", async () => {
    db.resourcesPage.findUnique.mockResolvedValue(page({ createdById: "u1" }) as never);
    db.domainLeadAssignment.findMany.mockResolvedValue([] as never);
    expect(await get()).toMatchObject({ canEdit: true, domains: null });
  });

  it("labels a hub with no domain as lab-wide", async () => {
    db.resourcesPage.findUnique.mockResolvedValue(page({ domainId: null, domain: null }) as never);
    expect((await get()).hub.domainName).toBe("Lab-wide");
  });

  it("lets only Core and its creator edit a lab-wide hub", async () => {
    db.resourcesPage.findUnique.mockResolvedValue(page({ domainId: null, domain: null }) as never);
    db.domainLeadAssignment.findFirst.mockResolvedValue({ id: "a1" } as never);
    expect((await get()).canEdit).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect((await get()).canEdit).toBe(true);
  });

  it("marks a lead of the hub's domain as an editor", async () => {
    db.domainLeadAssignment.findFirst.mockResolvedValue({ id: "a1" } as never);
    expect((await get()).canEdit).toBe(true);
  });

  it("404s a draft for someone who can't edit it and shows it to its creator", async () => {
    db.resourcesPage.findUnique.mockResolvedValue(page({ publishedAt: null }) as never);
    await expect(get()).rejects.toMatchObject({ status: 404 });
    db.resourcesPage.findUnique.mockResolvedValue(page({ publishedAt: null, createdById: "u1" }) as never);
    expect(await get()).toMatchObject({ hub: { published: false }, canEdit: true });
  });

  it("404s a hub that doesn't exist", async () => {
    db.resourcesPage.findUnique.mockResolvedValue(null);
    await expect(get()).rejects.toMatchObject({ status: 404 });
    expect(db.resourcesPage.findFirst).not.toHaveBeenCalled();
  });
});

describe("banner action", () => {
  beforeEach(() => db.resourcesPage.findUnique.mockResolvedValue(page({ createdById: "u1" }) as never));

  it("saves the title, description and cover for an editor", async () => {
    expect(
      await post({ intent: "banner", title: "  Design   studio ", description: " What  we\n share ", url: "pattern:orbit-field" }),
    ).toEqual({ ok: true });
    expect(updateResourcesPageBanner).toHaveBeenCalledWith({
      actorId: "u1",
      pageId: "p1",
      title: "Design studio",
      description: "What we share",
      coverUrl: "pattern:orbit-field",
      request: expect.any(Request),
    });
  });

  it("clears a blank description and caps a long one", async () => {
    await post({ intent: "banner", title: "Design", description: "   ", url: "" });
    expect(updateResourcesPageBanner).toHaveBeenLastCalledWith(expect.objectContaining({ description: null }));
    await post({ intent: "banner", title: "Design", description: "x".repeat(400), url: "" });
    expect(updateResourcesPageBanner).toHaveBeenLastCalledWith(expect.objectContaining({ description: "x".repeat(280) }));
  });

  it("keeps a stored legacy cover with a decor query valid", async () => {
    await post({ intent: "banner", title: "Design", url: "pattern:petal-ledger?d=frame,seal&c=plum" });
    expect(updateResourcesPageBanner).toHaveBeenCalledWith(expect.objectContaining({ coverUrl: "pattern:petal-ledger?d=frame,seal&c=plum" }));
  });

  it("accepts an uploaded image and clears the cover on an empty url", async () => {
    await post({ intent: "banner", title: "Design", url: "/api/upload/raw?key=uploads%2Fa.webp" });
    expect(updateResourcesPageBanner).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Design", coverUrl: "/api/upload/raw?key=uploads%2Fa.webp" }));
    await post({ intent: "banner", title: "Design", url: "" });
    expect(updateResourcesPageBanner).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Design", coverUrl: null }));
  });

  it("rejects a blank title and an arbitrary image url", async () => {
    const blank = await post({ intent: "banner", title: "  ", url: "" });
    expect(blank.status).toBe(400);
    const bad = await post({ intent: "banner", title: "Design", url: "https://example.com/a.png" });
    expect(bad.status).toBe(400);
    expect(updateResourcesPageBanner).not.toHaveBeenCalled();
  });

  it("refuses anyone who can't edit the hub", async () => {
    db.resourcesPage.findUnique.mockResolvedValue(page() as never);
    await expect(post({ intent: "banner", title: "Hacked", url: "" })).rejects.toMatchObject({ status: 403 });
    expect(updateResourcesPageBanner).not.toHaveBeenCalled();
  });

  it("leaves the domain alone when it isn't changed", async () => {
    await post({ intent: "banner", title: "Design", url: "", domainId: "d1" });
    expect(vi.mocked(updateResourcesPageBanner).mock.calls[0][0]).not.toHaveProperty("domainId");
    expect(db.domain.findMany).not.toHaveBeenCalled();
  });

  describe("moving to another domain", () => {
    beforeEach(() => {
      vi.mocked(isCore).mockResolvedValue(true);
      db.domain.findMany.mockResolvedValue([
        { id: "d1", displayName: "Design", resourcesPage: { id: "p1" } },
        { id: "d2", displayName: "Dev", resourcesPage: { id: "p2" } },
        { id: "d3", displayName: "Product", resourcesPage: null },
      ] as never);
    });

    it("moves the hub to a free domain", async () => {
      expect(await post({ intent: "banner", title: "Design", url: "", domainId: "d3" })).toEqual({ ok: true });
      expect(updateResourcesPageBanner).toHaveBeenCalledWith(expect.objectContaining({ pageId: "p1", domainId: "d3" }));
    });

    it("makes the hub lab-wide", async () => {
      await post({ intent: "banner", title: "Design", url: "", domainId: "lab-wide" });
      expect(updateResourcesPageBanner).toHaveBeenCalledWith(expect.objectContaining({ domainId: null }));
    });

    it("refuses a domain that already has a hub", async () => {
      const res = await post({ intent: "banner", title: "Design", url: "", domainId: "d2" });
      expect(res.status).toBe(409);
      expect(updateResourcesPageBanner).not.toHaveBeenCalled();
    });

    it("answers 409 when another hub takes the domain first", async () => {
      vi.mocked(updateResourcesPageBanner).mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
      const res = await post({ intent: "banner", title: "Design", url: "", domainId: "d3" });
      expect(res.status).toBe(409);
    });

    it("refuses a lead moving the hub to a domain they don't lead, or to lab-wide", async () => {
      vi.mocked(isCore).mockResolvedValue(false);
      db.domainLeadAssignment.findMany.mockResolvedValue([{ domainId: "d1" }] as never);
      db.domain.findMany.mockResolvedValue([{ id: "d1", displayName: "Design", resourcesPage: { id: "p1" } }] as never);
      expect((await post({ intent: "banner", title: "Design", url: "", domainId: "d3" })).status).toBe(403);
      expect((await post({ intent: "banner", title: "Design", url: "", domainId: "lab-wide" })).status).toBe(403);
      expect(updateResourcesPageBanner).not.toHaveBeenCalled();
    });
  });

  it("rejects an unknown intent", async () => {
    await expect(post({ intent: "title", title: "x" })).rejects.toMatchObject({ status: 400 });
  });
});
