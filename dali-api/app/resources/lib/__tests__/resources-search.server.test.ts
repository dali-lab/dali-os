import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  resourcesPage: { findMany: vi.fn() },
}));
const hub = vi.hoisted(() => ({ resourcesViewer: vi.fn(), ledDomainIds: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/resources/lib/resources.server", () => hub);

import { searchResourcesPages } from "../resources-search.server";

const like = { contains: "des", mode: "insensitive" as const };
const budget = { rawTake: 40, cap: 5 };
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
    expect(await searchResourcesPages(opts, "des", budget)).toEqual([]);
    expect(db.resourcesPage.findMany).not.toHaveBeenCalled();
  });

  it("limits a member to published hubs, their own drafts and the drafts of domains they lead", async () => {
    hub.ledDomainIds.mockResolvedValue(["d2"]);
    await searchResourcesPages(opts, "des", budget);
    expect(db.resourcesPage.findMany.mock.calls[0][0].where).toEqual({
      AND: [
        { OR: [{ publishedAt: { not: null } }, { createdById: "u1" }, { domainId: { in: ["d2"] } }] },
        { OR: [{ title: like }, { domain: { displayName: like } }] },
      ],
    });
  });

  it("does not restrict Core to published hubs", async () => {
    hub.resourcesViewer.mockResolvedValue({ core: true });
    await searchResourcesPages(opts, "des", budget);
    expect(db.resourcesPage.findMany.mock.calls[0][0].where.AND[0]).toEqual({});
    expect(hub.ledDomainIds).not.toHaveBeenCalled();
  });

  it("shows the domain, marks drafts and links to the hub", async () => {
    db.resourcesPage.findMany.mockResolvedValue([
      { id: "h1", title: "Design", publishedAt: new Date(0), domain: { displayName: "Design" } },
      { id: "h2", title: "Design drafts", publishedAt: null, domain: { displayName: "Fullstack" } },
      { id: "h3", title: "Designers", publishedAt: new Date(0), domain: null },
    ]);
    const out = await searchResourcesPages(opts, "des", budget);
    expect(out).toEqual([
      { type: "resources", id: "h1", title: "Design", subtitle: "Design", url: "/resources/h1" },
      { type: "resources", id: "h2", title: "Design drafts", subtitle: "Fullstack · Draft", url: "/resources/h2" },
      { type: "resources", id: "h3", title: "Designers", subtitle: "Resources", url: "/resources/h3" },
    ]);
  });

  it("requires every query word in the title or domain name", async () => {
    await searchResourcesPages(opts, "design/hub", budget);
    expect(db.resourcesPage.findMany.mock.calls[0][0].where.AND.slice(1)).toEqual(
      ["design", "hub"].map((w) => ({
        OR: [
          { title: { contains: w, mode: "insensitive" } },
          { domain: { displayName: { contains: w, mode: "insensitive" } } },
        ],
      })),
    );
  });

  it("fetches the most recently updated candidates first", async () => {
    await searchResourcesPages(opts, "des", budget);
    expect(db.resourcesPage.findMany.mock.calls[0][0].orderBy).toEqual([{ updatedAt: "desc" }, { id: "asc" }]);
  });

  it("ranks a title match above a domain-only match and prefers the newer of equal titles", async () => {
    db.resourcesPage.findMany.mockResolvedValue([
      { id: "dom", title: "Handbook", publishedAt: new Date(0), updatedAt: new Date(9), domain: { displayName: "Design" } },
      { id: "old", title: "Design old", publishedAt: new Date(0), updatedAt: new Date(1), domain: null },
      { id: "new", title: "Design new", publishedAt: new Date(0), updatedAt: new Date(5), domain: null },
    ]);
    const out = await searchResourcesPages(opts, "design", budget);
    expect(out.map((r) => r.id)).toEqual(["new", "old", "dom"]);
  });
});
