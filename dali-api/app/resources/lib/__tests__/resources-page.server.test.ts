import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    resourcesPage: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
    collabDocument: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  createResourcesPage,
  deleteResourcesPage,
  setResourcesPagePublished,
  updateResourcesPageBanner,
} from "~/resources/lib/resources-page.server";

const db = prisma as unknown as {
  resourcesPage: Record<string, ReturnType<typeof vi.fn>>;
  collabDocument: { deleteMany: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};
const actor = { kind: "member", userId: "u1" };
const request = new Request("http://localhost/");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
  db.resourcesPage.create.mockResolvedValue({ id: "h1" });
});

describe("createResourcesPage", () => {
  it("creates the hub for the creator and emits resources_page.created", async () => {
    expect(await createResourcesPage({ actorId: "u1", domainId: "d1", title: "Web", coverUrl: "c", request })).toEqual({ id: "h1" });
    expect(db.resourcesPage.create).toHaveBeenCalledWith({
      data: { createdById: "u1", domainId: "d1", title: "Web", coverUrl: "c" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "resources_page.created",
      entityId: "h1",
      actor,
      data: { domainId: "d1" },
      request,
    });
  });

  it("creates a lab-wide hub with no domain and saves its description", async () => {
    await createResourcesPage({ actorId: "u1", domainId: null, title: "Guide", description: "Start here", request });
    expect(db.resourcesPage.create.mock.calls[0][0].data).toEqual({
      createdById: "u1",
      domainId: null,
      title: "Guide",
      description: "Start here",
    });
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ type: "resources_page.created", data: { domainId: null } });
  });

  it("leaves out an empty title, description and cover, and emits nothing when the create throws", async () => {
    await createResourcesPage({ actorId: "u1", domainId: "d1", title: "", description: "", coverUrl: "" });
    expect(db.resourcesPage.create.mock.calls[0][0].data).toEqual({ createdById: "u1", domainId: "d1" });
    db.resourcesPage.create.mockRejectedValue(new Error("P2002"));
    vi.mocked(emit).mockClear();
    await expect(createResourcesPage({ actorId: "u1", domainId: "d1" })).rejects.toThrow("P2002");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("updateResourcesPageBanner", () => {
  it("updates title, description and cover and emits resources_page.updated", async () => {
    await updateResourcesPageBanner({ actorId: "u1", pageId: "h1", title: "T", description: "D", coverUrl: null });
    expect(db.resourcesPage.update).toHaveBeenCalledWith({ where: { id: "h1" }, data: { title: "T", description: "D", coverUrl: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "resources_page.updated",
      entityId: "h1",
      actor,
      data: { fields: ["title", "description", "coverUrl"] },
      request: undefined,
    });
  });

  it("moves the hub when given a domain, and says so in the event", async () => {
    await updateResourcesPageBanner({ actorId: "u1", pageId: "h1", title: "T", description: null, coverUrl: null, domainId: null });
    expect(db.resourcesPage.update).toHaveBeenCalledWith({ where: { id: "h1" }, data: { title: "T", description: null, coverUrl: null, domainId: null } });
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ data: { fields: ["title", "description", "coverUrl", "domainId"] } });
  });
});

describe("setResourcesPagePublished", () => {
  it("emits published when a draft is published", async () => {
    db.resourcesPage.findUnique.mockResolvedValue({ publishedAt: null });
    await setResourcesPagePublished({ actorId: "u1", pageId: "h1", published: true });
    expect(db.resourcesPage.update.mock.calls[0][0].data.publishedAt).toBeInstanceOf(Date);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({ type: "resources_page.published", entityId: "h1", actor }));
  });

  it("emits unpublished when a published hub goes back to draft", async () => {
    db.resourcesPage.findUnique.mockResolvedValue({ publishedAt: new Date() });
    await setResourcesPagePublished({ actorId: "u1", pageId: "h1", published: false });
    expect(db.resourcesPage.update).toHaveBeenCalledWith({ where: { id: "h1" }, data: { publishedAt: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({ type: "resources_page.unpublished" }));
  });

  it("emits nothing when the state does not change", async () => {
    db.resourcesPage.findUnique.mockResolvedValue({ publishedAt: new Date() });
    await setResourcesPagePublished({ actorId: "u1", pageId: "h1", published: true });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.resourcesPage.findUnique.mockResolvedValue({ publishedAt: null });
    db.resourcesPage.update.mockRejectedValue(new Error("boom"));
    await expect(setResourcesPagePublished({ actorId: "u1", pageId: "h1", published: true })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteResourcesPage", () => {
  it("removes the collab room and the hub together and emits resources_page.deleted", async () => {
    await deleteResourcesPage({ actorId: "u1", pageId: "h1", request });
    expect(db.collabDocument.deleteMany).toHaveBeenCalledWith({ where: { name: "resources:h1:body" } });
    expect(db.resourcesPage.delete).toHaveBeenCalledWith({ where: { id: "h1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "resources_page.deleted",
      entityId: "h1",
      actor,
      data: {},
      request,
    });
  });

  it("emits nothing when the delete throws", async () => {
    db.resourcesPage.delete.mockRejectedValue(new Error("boom"));
    await expect(deleteResourcesPage({ actorId: "u1", pageId: "h1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
