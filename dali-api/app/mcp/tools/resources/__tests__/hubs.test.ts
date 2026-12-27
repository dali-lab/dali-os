import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  resourcesPage: { findMany: vi.fn() },
}));
const hub = vi.hoisted(() => ({
  resourcesViewer: vi.fn(),
  loadHubAccess: vi.fn(),
  ledDomainIds: vi.fn(),
  checkHubMove: vi.fn(),
}));
const read = vi.hoisted(() => ({ readDocAsBlocks: vi.fn() }));
const writes = vi.hoisted(() => ({ setResourcesPagePublished: vi.fn(), updateResourcesPageBanner: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/resources/lib/resources.server", () => hub);
vi.mock("~/collab/read", () => read);
vi.mock("~/resources/lib/resources-page.server", () => writes);
vi.mock("~/collab/blocknote-server", () => ({ blocksToMarkdown: vi.fn(async () => "# Welcome\n\nBody text") }));

import { runGetResourcesPage, runListResourcesPages, runManageResourcesPage } from "../hubs";
import { RESOURCES_TOOLS } from "..";
import type { McpCtx } from "~/mcp/registry";

const ctx = (id = "me"): McpCtx => ({
  user: { id, daliEmail: null, dartmouthEmail: null, netId: null, firstName: "Ada", lastName: "Lovelace" },
  scopes: ["mcp:read", "mcp:write"],
  request: new Request("http://x/mcp", { method: "POST" }),
});

type HubRow = { id: string; title: string; description: string | null; coverUrl: string | null; publishedAt: Date | null; domainId: string | null; createdById: string | null; domain: { displayName: string } | null };
const HUB: HubRow = {
  id: "hub1",
  title: "Design",
  description: "Design guides",
  coverUrl: null,
  publishedAt: new Date(0),
  domainId: "d1",
  createdById: "lead",
  domain: { displayName: "Design" },
};
const access = (over: Partial<{ canEdit: boolean; core: boolean; viewerId: string; hub: HubRow }> = {}) => ({
  hub: HUB,
  viewerId: "me",
  core: false,
  canEdit: false,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  hub.resourcesViewer.mockResolvedValue({ core: false });
  hub.loadHubAccess.mockResolvedValue(access());
  hub.ledDomainIds.mockResolvedValue([]);
  read.readDocAsBlocks.mockResolvedValue([{ id: "b", type: "paragraph" }]);
});

describe("registration", () => {
  it("lists the hub tools, open to every member", () => {
    expect(RESOURCES_TOOLS.map((t) => t.def.name)).toEqual([
      "list_resources_pages",
      "get_resources_page",
      "manage_resources_page",
    ]);
    expect(RESOURCES_TOOLS.every((t) => t.featureFlag === undefined)).toBe(true);
    const scopes = Object.fromEntries(RESOURCES_TOOLS.map((t) => [t.def.name, t.def.requiredScope]));
    expect(scopes).toEqual({
      list_resources_pages: "mcp:read",
      get_resources_page: "mcp:read",
      manage_resources_page: "mcp:write",
    });
  });
});

describe("list_resources_pages", () => {
  const row = (id: string, publishedAt: Date | null, domainId: string | null, createdById: string | null) => ({
    id,
    title: `Hub ${id}`,
    description: id === "h1" ? "About h1" : null,
    publishedAt,
    domainId,
    createdById,
    domain: domainId ? { displayName: `Domain ${domainId}` } : null,
  });

  it("is not found when the flag is off or the caller is not a member", async () => {
    hub.resourcesViewer.mockResolvedValue(null);
    await expect(runListResourcesPages(ctx())).rejects.toMatchObject({ status: 404 });
    expect(db.resourcesPage.findMany).not.toHaveBeenCalled();
  });

  it("limits a member to published hubs, their own drafts and the drafts of domains they lead", async () => {
    hub.ledDomainIds.mockResolvedValue(["d2"]);
    db.resourcesPage.findMany.mockResolvedValue([
      row("h1", new Date(0), "d1", "x"),
      row("h2", null, "d2", "x"),
      row("h3", null, "d3", "me"),
    ]);
    const { hubs } = await runListResourcesPages(ctx());
    expect(db.resourcesPage.findMany.mock.calls[0][0].where).toEqual({
      OR: [{ publishedAt: { not: null } }, { createdById: "me" }, { domainId: { in: ["d2"] } }],
    });
    expect(hubs).toEqual([
      { id: "h1", domainId: "d1", domain: "Domain d1", title: "Hub h1", description: "About h1", published: true, canEdit: false, url: "/resources/h1" },
      { id: "h2", domainId: "d2", domain: "Domain d2", title: "Hub h2", description: null, published: false, canEdit: true, url: "/resources/h2" },
      { id: "h3", domainId: "d3", domain: "Domain d3", title: "Hub h3", description: null, published: false, canEdit: true, url: "/resources/h3" },
    ]);
  });

  it("lists a lab-wide hub with no domain, editable only by its creator among members", async () => {
    hub.ledDomainIds.mockResolvedValue(["d2"]);
    db.resourcesPage.findMany.mockResolvedValue([row("h4", new Date(0), null, "x"), row("h5", null, null, "me")]);
    const { hubs } = await runListResourcesPages(ctx());
    expect(hubs.map((h) => [h.id, h.domainId, h.domain, h.canEdit])).toEqual([
      ["h4", null, null, false],
      ["h5", null, null, true],
    ]);
  });

  it("shows Core every hub and marks all editable", async () => {
    hub.resourcesViewer.mockResolvedValue({ core: true });
    db.resourcesPage.findMany.mockResolvedValue([row("h2", null, "d2", "x")]);
    const { hubs } = await runListResourcesPages(ctx("core"));
    expect(db.resourcesPage.findMany.mock.calls[0][0].where).toEqual({});
    expect(hub.ledDomainIds).not.toHaveBeenCalled();
    expect(hubs[0]).toMatchObject({ published: false, canEdit: true });
  });
});

describe("get_resources_page", () => {
  it("asks for a hubId or domainId", async () => {
    await expect(runGetResourcesPage(ctx(), {})).rejects.toMatchObject({ status: 400 });
    expect(hub.loadHubAccess).not.toHaveBeenCalled();
  });

  it("is not found when the hub is hidden from the caller (flag off, non-member or draft)", async () => {
    hub.loadHubAccess.mockResolvedValue(null);
    await expect(runGetResourcesPage(ctx(), { hubId: "hub1" })).rejects.toMatchObject({ status: 404 });
    expect(read.readDocAsBlocks).not.toHaveBeenCalled();
  });

  it("returns the page as Markdown", async () => {
    const out = await runGetResourcesPage(ctx(), { domainId: "d1" });
    expect(hub.loadHubAccess).toHaveBeenCalledWith("me", { domainId: "d1" }, expect.any(Request));
    expect(read.readDocAsBlocks).toHaveBeenCalledWith("resources:hub1:body");
    expect(out).toMatchObject({
      id: "hub1",
      title: "Design",
      description: "Design guides",
      domain: "Design",
      published: true,
      canEdit: false,
      url: "/resources/hub1",
      markdown: "# Welcome\n\nBody text",
    });
  });

  it("returns an empty page for a hub nobody has written in yet", async () => {
    read.readDocAsBlocks.mockResolvedValue([]);
    expect((await runGetResourcesPage(ctx(), { hubId: "hub1" })).markdown).toBe("");
  });
});

describe("manage_resources_page", () => {
  const DRAFT: HubRow = { ...HUB, publishedAt: null, coverUrl: "/cover.png", description: "Where to start" };

  it("rejects an unknown action or a rename without a title before loading the hub", async () => {
    await expect(runManageResourcesPage(ctx(), { action: "archive" as never, hubId: "hub1" })).rejects.toMatchObject({ status: 400 });
    await expect(runManageResourcesPage(ctx(), { action: "rename", hubId: "hub1" })).rejects.toMatchObject({ status: 400 });
    await expect(runManageResourcesPage(ctx(), { action: "rename", hubId: "hub1", title: " \n " })).rejects.toMatchObject({ status: 400 });
    expect(hub.loadHubAccess).not.toHaveBeenCalled();
  });

  it("asks for a hubId or domainId", async () => {
    await expect(runManageResourcesPage(ctx(), { action: "publish" })).rejects.toMatchObject({ status: 400 });
  });

  it("is not found when the hub is hidden from the caller", async () => {
    hub.loadHubAccess.mockResolvedValue(null);
    await expect(runManageResourcesPage(ctx(), { action: "publish", hubId: "hub1" })).rejects.toMatchObject({ status: 404 });
    expect(writes.setResourcesPagePublished).not.toHaveBeenCalled();
  });

  it("refuses a member who can read the hub but not edit it", async () => {
    await expect(runManageResourcesPage(ctx(), { action: "unpublish", hubId: "hub1" })).rejects.toMatchObject({ status: 403 });
    await expect(runManageResourcesPage(ctx(), { action: "rename", hubId: "hub1", title: "New" })).rejects.toMatchObject({ status: 403 });
    expect(writes.setResourcesPagePublished).not.toHaveBeenCalled();
    expect(writes.updateResourcesPageBanner).not.toHaveBeenCalled();
  });

  it("publishes a draft as the caller", async () => {
    hub.loadHubAccess.mockResolvedValue(access({ canEdit: true, hub: DRAFT }));
    const out = await runManageResourcesPage(ctx(), { action: "publish", domainId: "d1" });
    expect(hub.loadHubAccess).toHaveBeenCalledWith("me", { action: "publish", domainId: "d1" }, expect.any(Request));
    expect(writes.setResourcesPagePublished).toHaveBeenCalledWith({
      actorId: "me",
      pageId: "hub1",
      request: expect.any(Request),
      published: true,
    });
    expect(out).toEqual({ id: "hub1", title: "Design", domainId: "d1", published: true, url: "/resources/hub1" });
  });

  it("unpublishes a hub back to a draft", async () => {
    hub.loadHubAccess.mockResolvedValue(access({ canEdit: true }));
    const out = await runManageResourcesPage(ctx(), { action: "unpublish", hubId: "hub1" });
    expect(writes.setResourcesPagePublished).toHaveBeenCalledWith(expect.objectContaining({ pageId: "hub1", published: false }));
    expect(out.published).toBe(false);
  });

  it("renames with a tidied title and keeps the description, cover and published state", async () => {
    hub.loadHubAccess.mockResolvedValue(access({ canEdit: true, hub: DRAFT }));
    const out = await runManageResourcesPage(ctx(), { action: "rename", hubId: "hub1", title: "  Design \n guides  " });
    expect(writes.updateResourcesPageBanner).toHaveBeenCalledWith({
      actorId: "me",
      pageId: "hub1",
      request: expect.any(Request),
      title: "Design guides",
      description: "Where to start",
      coverUrl: "/cover.png",
    });
    expect(writes.setResourcesPagePublished).not.toHaveBeenCalled();
    expect(out).toEqual({ id: "hub1", title: "Design guides", domainId: "d1", published: false, url: "/resources/hub1" });
  });

  it("cuts a long title to 120 characters", async () => {
    hub.loadHubAccess.mockResolvedValue(access({ canEdit: true }));
    await runManageResourcesPage(ctx(), { action: "rename", hubId: "hub1", title: "x".repeat(130) });
    expect(writes.updateResourcesPageBanner.mock.calls[0][0].title).toHaveLength(120);
  });

  describe("move", () => {
    it("needs toDomainId", async () => {
      hub.loadHubAccess.mockResolvedValue(access({ canEdit: true }));
      await expect(runManageResourcesPage(ctx(), { action: "move", hubId: "hub1" })).rejects.toMatchObject({ status: 400 });
      expect(hub.checkHubMove).not.toHaveBeenCalled();
    });

    it("refuses a member who can't edit the hub", async () => {
      await expect(runManageResourcesPage(ctx(), { action: "move", hubId: "hub1", toDomainId: "d2" })).rejects.toMatchObject({ status: 403 });
      expect(hub.checkHubMove).not.toHaveBeenCalled();
    });

    it("moves the hub, keeping its title, description and cover", async () => {
      hub.loadHubAccess.mockResolvedValue(access({ canEdit: true, core: true, hub: DRAFT }));
      hub.checkHubMove.mockResolvedValue({ domainId: "d2" });
      const out = await runManageResourcesPage(ctx(), { action: "move", hubId: "hub1", toDomainId: "d2" });
      expect(hub.checkHubMove).toHaveBeenCalledWith("me", true, "d2");
      expect(writes.updateResourcesPageBanner).toHaveBeenCalledWith({
        actorId: "me",
        pageId: "hub1",
        request: expect.any(Request),
        title: "Design",
        description: "Where to start",
        coverUrl: "/cover.png",
        domainId: "d2",
      });
      expect(out).toEqual({ id: "hub1", title: "Design", domainId: "d2", published: false, url: "/resources/hub1" });
    });

    it("makes a hub lab-wide", async () => {
      hub.loadHubAccess.mockResolvedValue(access({ canEdit: true, core: true }));
      hub.checkHubMove.mockResolvedValue({ domainId: null });
      const out = await runManageResourcesPage(ctx(), { action: "move", hubId: "hub1", toDomainId: "lab-wide" });
      expect(writes.updateResourcesPageBanner).toHaveBeenCalledWith(expect.objectContaining({ domainId: null }));
      expect(out.domainId).toBeNull();
    });

    it("does nothing when the hub is already in that domain", async () => {
      hub.loadHubAccess.mockResolvedValue(access({ canEdit: true }));
      const out = await runManageResourcesPage(ctx(), { action: "move", hubId: "hub1", toDomainId: "d1" });
      expect(hub.checkHubMove).not.toHaveBeenCalled();
      expect(writes.updateResourcesPageBanner).not.toHaveBeenCalled();
      expect(out.domainId).toBe("d1");
    });

    it("passes on a refused or taken domain", async () => {
      hub.loadHubAccess.mockResolvedValue(access({ canEdit: true }));
      hub.checkHubMove.mockResolvedValue({ error: "You can't move this hub to that domain.", status: 403 });
      await expect(runManageResourcesPage(ctx(), { action: "move", hubId: "hub1", toDomainId: "d9" })).rejects.toMatchObject({ status: 403 });
      hub.checkHubMove.mockResolvedValue({ error: "That domain already has a hub.", status: 409 });
      await expect(runManageResourcesPage(ctx(), { action: "move", hubId: "hub1", toDomainId: "d2" })).rejects.toMatchObject({ status: 409 });
      expect(writes.updateResourcesPageBanner).not.toHaveBeenCalled();
    });

    it("answers 409 when another hub takes the domain first", async () => {
      hub.loadHubAccess.mockResolvedValue(access({ canEdit: true, core: true }));
      hub.checkHubMove.mockResolvedValue({ domainId: "d2" });
      writes.updateResourcesPageBanner.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
      await expect(runManageResourcesPage(ctx(), { action: "move", hubId: "hub1", toDomainId: "d2" })).rejects.toMatchObject({ status: 409 });
    });
  });
});
