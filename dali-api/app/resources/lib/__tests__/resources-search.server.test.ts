import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  resourcesPage: { findMany: vi.fn() },
}));
const hub = vi.hoisted(() => ({ resourcesViewer: vi.fn(), ledDomainIds: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/resources/lib/resources.server", () => hub);

import { searchResourcesPages } from "../resources-search.server";

const like = { contains: "des", mode: "insensitive" as const };
const budget = { rawTake: 40, cap: 5, ordered: false };
const opts = { userId: "u1" };

beforeEach(() => {
  vi.resetAllMocks();
  hub.resourcesViewer.mockResolvedValue({ core: false });
  hub.ledDomainIds.mockResolvedValue([]);
  db.resourcesPage.findMany.mockResolvedValue([]);
});

describe("searchResourcesPages", () => {
  it("returns nothing, without querying, when the flag is off or the caller is not a member", async () => {
    hub.resourcesViewer.mockResolvedValue(null);
    expect(await searchResourcesPages(opts, "des", like, budget)).toEqual([]);
    expect(db.resourcesPage.findMany).not.toHaveBeenCalled();
  });

  it("limits a member to published hubs, their own drafts and the drafts of domains they lead", async () => {
    hub.ledDomainIds.mockResolvedValue(["d2"]);
    await searchResourcesPages(opts, "des", like, budget);
    expect(db.resourcesPage.findMany.mock.calls[0][0].where).toEqual({
      AND: [
        { OR: [{ publishedAt: { not: null } }, { createdById: "u1" }, { domainId: { in: ["d2"] } }] },
        { OR: [{ title: like }, { domain: { displayName: like } }] },
      ],
    });
  });

  it("does not restrict Core to published hubs", async () => {
    hub.resourcesViewer.mockResolvedValue({ core: true });
    await searchResourcesPages(opts, "des", like, budget);
    expect(db.resourcesPage.findMany.mock.calls[0][0].where.AND[0]).toEqual({});
    expect(hub.ledDomainIds).not.toHaveBeenCalled();
  });

  it("shows the domain, marks drafts and links to the hub", async () => {
    db.resourcesPage.findMany.mockResolvedValue([
      { id: "h1", title: "Design", publishedAt: new Date(0), domain: { displayName: "Design" } },
      { id: "h2", title: "Design drafts", publishedAt: null, domain: { displayName: "Fullstack" } },
      { id: "h3", title: "Designers", publishedAt: new Date(0), domain: null },
    ]);
    const out = await searchResourcesPages(opts, "des", like, budget);
    expect(out).toEqual([
      { type: "resources", id: "h1", title: "Design", subtitle: "Design", url: "/resources/h1" },
      { type: "resources", id: "h2", title: "Design drafts", subtitle: "Fullstack · Draft", url: "/resources/h2" },
      { type: "resources", id: "h3", title: "Designers", subtitle: "Resources", url: "/resources/h3" },
    ]);
  });

  it("orders candidates by id when a single category is paged", async () => {
    await searchResourcesPages(opts, "des", like, { ...budget, ordered: true });
    expect(db.resourcesPage.findMany.mock.calls[0][0].orderBy).toEqual({ id: "asc" });
  });
});
