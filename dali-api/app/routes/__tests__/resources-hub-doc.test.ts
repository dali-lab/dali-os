import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    resourcesPage: { findUnique: vi.fn() },
    page: { findMany: vi.fn() },
    domainLeadAssignment: { findFirst: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), getUserRoles: vi.fn(), isCore: vi.fn(), isCurrentMember: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectPartnerToPortal: vi.fn(), isLabMemberSession: vi.fn(async () => true) }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({
  PAGE_ACCESS_SELECT: { id: true },
  getPageAccessBulk: vi.fn(),
  resolvePageGeneralAccess: vi.fn(),
}));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn() }));
vi.mock("~/components/doc", () => ({ DocEditor: vi.fn() }));
vi.mock("~/components/resources/HubDocLinks", () => ({ HubDocLinkScope: vi.fn() }));
vi.mock("~/components/sharing/ShareDialog", () => ({ ShareDialog: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore, isCurrentMember } from "~/lib/roles";
import { isLabMemberSession, redirectPartnerToPortal, requireAuth } from "~/lib/auth";
import { getPageAccessBulk, resolvePageGeneralAccess } from "~/lib/pageAccess.server";
import { canManageSharing } from "~/lib/page-share-access.server";
import { readDocAsBlocks } from "~/collab/read";
import { handle, loader } from "../resources.$pageId.docs.$docId";

const db = vi.mocked(prisma, true);
const link = (id: string) => ({ type: "link", href: `/documents/${id}`, content: [{ type: "text", text: id, styles: {} }] });
const hubContent = (...ids: string[]) => [{ type: "paragraph", content: ids.map(link), children: [] }];
const doc = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Title ${id}`,
  updatedAt: new Date("2026-12-01T12:00:00Z"),
  contentDocId: null,
  archivedAt: null,
  workspaceType: "Lab",
  workspaceId: null,
  createdById: "u9",
  ...over,
});
const view = { canView: true, canEdit: false, canComment: false };
const edit = { canView: true, canEdit: true, canComment: true };
const none = { canView: false, canEdit: false, canComment: false };

let rows: ReturnType<typeof doc>[];
let access: Record<string, typeof view>;
const get = (docId = "a") =>
  loader({ request: new Request(`http://localhost/resources/h1/docs/${docId}`), params: { pageId: "h1", docId }, context: {} } as never) as Promise<any>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", email: "ada@example.edu", firstName: "Ada", lastName: "Lovelace" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(redirectPartnerToPortal).mockResolvedValue(null as never);
  vi.mocked(isCurrentMember).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  db.domainLeadAssignment.findFirst.mockResolvedValue(null);
  rows = [doc("a"), doc("b"), doc("c")];
  access = { a: view, b: view, c: view };
  db.resourcesPage.findUnique.mockImplementation((async (args: { select: Record<string, unknown> }) =>
    "contentJson" in args.select
      ? { contentJson: hubContent("a", "b", "c") }
      : { id: "h1", title: "Design", description: null, coverUrl: null, publishedAt: new Date(0), domainId: "d1", createdById: "u9", domain: null }) as never);
  db.page.findMany.mockImplementation((async () => rows) as never);
  vi.mocked(getPageAccessBulk).mockImplementation((async () => new Map(Object.entries(access))) as never);
  vi.mocked(readDocAsBlocks).mockResolvedValue([{ type: "paragraph", content: [{ type: "text", text: "Hello", styles: {} }], children: [] }] as never);
  vi.mocked(resolvePageGeneralAccess).mockResolvedValue({ linkAccess: "LabMembers", linkPermission: "View" } as never);
  vi.mocked(canManageSharing).mockResolvedValue(true);
});

describe("hub doc view loader", () => {
  it("serves a linked doc with its title, date, content and hub", async () => {
    const data = await get();
    expect(data).toMatchObject({
      state: "ready",
      hub: { id: "h1", title: "Design" },
      doc: { id: "a", title: "Title a", updatedAt: "2026-12-01T12:00:00.000Z" },
      canEditDoc: false,
      banner: null,
    });
    expect(data.blocks).toHaveLength(1);
    expect(data.docIds).toEqual(["a", "b", "c"]);
  });

  it("redirects a doc the hub does not link to into Drive", async () => {
    const thrown = await get("zzz").catch((e) => e);
    expect(thrown).toBeInstanceOf(Response);
    expect(thrown.status).toBe(302);
    expect(thrown.headers.get("Location")).toBe("/documents/zzz");
    expect(db.page.findMany).not.toHaveBeenCalled();
  });

  it("reads the doc's own content room when it has one", async () => {
    rows[0] = doc("a", { contentDocId: "custom-room" });
    await get();
    expect(readDocAsBlocks).toHaveBeenCalledWith("custom-room");
  });

  it("looks the docs up with one query and one bulk access check", async () => {
    await get();
    expect(db.page.findMany).toHaveBeenCalledTimes(1);
    expect(getPageAccessBulk).toHaveBeenCalledTimes(1);
  });

  it("calls a doc with no written content empty", async () => {
    vi.mocked(readDocAsBlocks).mockResolvedValue([]);
    expect((await get()).state).toBe("empty");
  });

  it("hides the title when the viewer has no access", async () => {
    access.a = none;
    const data = await get();
    expect(data).toMatchObject({ state: "hidden", doc: null, blocks: [], canEditDoc: false });
    expect(JSON.stringify(data)).not.toContain("Title a");
    expect(readDocAsBlocks).not.toHaveBeenCalled();
  });

  it("hides a doc that no longer exists", async () => {
    rows = [doc("b")];
    expect((await get()).state).toBe("hidden");
  });

  it("hides a trashed doc from someone who can't edit it, without its title", async () => {
    rows[0] = doc("a", { archivedAt: new Date() });
    access.a = view;
    const data = await get();
    expect(data.state).toBe("hidden");
    expect(JSON.stringify(data)).not.toContain("Title a");
  });

  it("lets someone who can edit a trashed doc restore it", async () => {
    rows[0] = doc("a", { archivedAt: new Date() });
    access.a = edit;
    const data = await get();
    expect(data).toMatchObject({ state: "trash", doc: { id: "a", title: "Title a" }, canEditDoc: false });
    expect(readDocAsBlocks).not.toHaveBeenCalled();
  });

  it("offers Edit in Drive only to someone who can edit the doc", async () => {
    expect((await get()).canEditDoc).toBe(false);
    access.a = edit;
    expect((await get()).canEditDoc).toBe(true);
  });

  describe("more in the hub", () => {
    it("lists the other linked docs in hub order, without the current one", async () => {
      expect((await get("b")).more).toEqual([
        { id: "a", title: "Title a" },
        { id: "c", title: "Title c" },
      ]);
    });

    it("leaves out docs the viewer can't open and docs in the trash", async () => {
      access.b = none;
      rows[2] = doc("c", { archivedAt: new Date() });
      expect((await get("a")).more).toEqual([]);
    });

    it("carries each doc's icon for the footer", async () => {
      rows[2] = doc("c", { iconEmoji: "💡" });
      expect((await get("a")).more).toContainEqual({ id: "c", title: "Title c", iconEmoji: "💡" });
    });

    it("caps the list at five", async () => {
      const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
      rows = ids.map((id) => doc(id));
      access = Object.fromEntries(ids.map((id) => [id, view]));
      db.resourcesPage.findUnique.mockImplementation((async (args: { select: Record<string, unknown> }) =>
        "contentJson" in args.select
          ? { contentJson: hubContent(...ids) }
          : { id: "h1", title: "Design", publishedAt: new Date(0), domainId: "d1", createdById: "u9", domain: null }) as never);
      expect((await get("a")).more.map((m: { id: string }) => m.id)).toEqual(["b", "c", "d", "e", "f"]);
    });

    it("is empty when the hub links only this doc", async () => {
      db.resourcesPage.findUnique.mockImplementation((async (args: { select: Record<string, unknown> }) =>
        "contentJson" in args.select
          ? { contentJson: hubContent("a") }
          : { id: "h1", title: "Design", publishedAt: new Date(0), domainId: "d1", createdById: "u9", domain: null }) as never);
      expect((await get()).more).toEqual([]);
    });
  });

  describe("members banner", () => {
    beforeEach(() => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(resolvePageGeneralAccess).mockResolvedValue({ linkAccess: "Restricted", linkPermission: "View" } as never);
    });

    it("shows a hub editor when the audience can't open the doc", async () => {
      rows[0] = doc("a", { workspaceType: "Core" });
      expect((await get()).banner).toEqual({ scope: "Core", canShare: true, workspaceType: "Core" });
    });

    it("only offers Share to someone who can manage the doc's sharing", async () => {
      vi.mocked(canManageSharing).mockResolvedValue(false);
      expect((await get()).banner).toMatchObject({ scope: "specific people", canShare: false });
    });

    it("stays away when members can open the doc", async () => {
      vi.mocked(resolvePageGeneralAccess).mockResolvedValue({ linkAccess: "LabMembers", linkPermission: "View" } as never);
      expect((await get()).banner).toBeNull();
    });

    it("never shows to a viewer who can't edit the hub", async () => {
      vi.mocked(isCore).mockResolvedValue(false);
      expect((await get()).banner).toBeNull();
      expect(resolvePageGeneralAccess).not.toHaveBeenCalled();
    });
  });

  it("404s a draft hub for someone who can't edit it", async () => {
    db.resourcesPage.findUnique.mockResolvedValue({ id: "h1", title: "Design", publishedAt: null, domainId: "d1", createdById: "u9", domain: null } as never);
    await expect(get()).rejects.toMatchObject({ status: 404 });
  });
});

describe("breadcrumbs", () => {
  const trail = (data: unknown) => handle.breadcrumbTrail(data);

  it("names Resources, the hub and the doc", () => {
    expect(trail({ hub: { id: "h1", title: "Design" }, doc: { title: "Guide" } })).toEqual([
      { label: "Resources", to: "/resources" },
      { label: "Design", to: "/resources/h1" },
      { label: "Guide" },
    ]);
  });

  it("says Not available for a hidden doc", () => {
    expect(trail({ hub: { id: "h1", title: "Design" }, doc: null })?.[2]).toEqual({ label: "Not available" });
  });
});
