import { describe, it, expect, vi, beforeEach } from "vitest";

const spaces = vi.hoisted(() => ({
  projects: {} as Record<string, { archived: boolean; earlierOnly: boolean; pastReader: boolean }>,
  offerings: {} as Record<string, { archived: boolean; pastReader: boolean; instructor: boolean }>,
}));
vi.mock("~/lib/space-access.server", () => ({
  projectSpaceState: async (_user: string, id: string) => spaces.projects[id] ?? { archived: false, earlierOnly: false, pastReader: false },
  offeringSpaceState: async (_user: string, id: string) => spaces.offerings[id] ?? { archived: false, pastReader: false, instructor: false },
}));
vi.mock("~/drive/lib/drive.server", () => ({
  loadDriveScope: vi.fn(),
  buildLinkedProcessMap: vi.fn(),
}));
vi.mock("~/lib/auth", () => ({ isImpersonating: vi.fn() }));
vi.mock("~/drive/lib/item-owners.server", () => ({ withOwnerNames: vi.fn(async (scopes: unknown) => scopes) }));
vi.mock("~/lib/roles", () => ({ isProjectMember: vi.fn().mockResolvedValue(false) }));
vi.mock("~/lib/offering-manager.server", () => ({ isOfferingManager: vi.fn().mockResolvedValue(false) }));
vi.mock("~/lib/user-pages.server", () => ({ favoritePageIds: vi.fn(), favoritePageWorkspaces: vi.fn() }));
vi.mock("~/drive/lib/drive-shared.server", () => ({ loadSharedWithMe: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/drive/lib/drive-roots.server", () => ({
  findAllRoots: vi.fn(),
  ensureAllRoots: vi.fn(),
}));

import { loadDriveScope, buildLinkedProcessMap } from "~/drive/lib/drive.server";
import { isImpersonating } from "~/lib/auth";
import type { AuthSuccess } from "~/lib/auth";
import { favoritePageIds, favoritePageWorkspaces } from "~/lib/user-pages.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { findAllRoots, ensureAllRoots } from "~/drive/lib/drive-roots.server";
import { isProjectMember } from "~/lib/roles";
import { loadSharedWithMe } from "~/drive/lib/drive-shared.server";
import { favoriteSpaceItems, liftOrphans, loadDriveScopeContents, loadDriveScopeList, loadDriveScopes } from "~/drive/lib/drive-scopes.server";
import type { DriveItem } from "~/drive/lib/drive.server";

const VIEWER = { ok: true, user: { sub: "viewer" } } as unknown as AuthSuccess;

const form = (id: string, parentFolderId: string | null): DriveItem => ({
  type: "form",
  id,
  title: id,
  parentFolderId,
  iconEmoji: null,
  updatedAt: new Date(0),
  href: `/forms/edit/${id}`,
});

const folder = (id: string, parentFolderId: string | null): DriveItem => ({
  type: "folder",
  id,
  title: id,
  parentFolderId,
  iconEmoji: null,
  updatedAt: new Date(0),
  href: `/documents/${id}`,
});

// A carved-out space lists a subset of its workspace. The browser builds its
// tree from parentFolderId, so an item pointing at a parent the space doesn't
// hold is never drawn — it disappears from the Drive rather than rendering
// somewhere wrong. That happens as soon as a Core-scoped folder is moved
// inside an unscoped Lab folder.
describe("liftOrphans", () => {
  it("lifts an item whose parent isn't in the space to the top level", () => {
    const out = liftOrphans([folder("core-ish", "some-lab-folder"), form("a", "core-ish")]);
    expect(out.find((i) => i.id === "core-ish")?.parentFolderId).toBeNull();
    // Its own children still resolve, so the subtree stays intact under it.
    expect(out.find((i) => i.id === "a")?.parentFolderId).toBe("core-ish");
  });

  it("leaves items whose parent is present exactly where they are", () => {
    const items = [folder("root", null), form("a", "root"), form("b", null)];
    const out = liftOrphans(items);
    expect(out.map((i) => i.parentFolderId)).toEqual([null, "root", null]);
  });

  it("lifts every orphan, not just the first", () => {
    const out = liftOrphans([form("a", "gone"), form("b", "also-gone")]);
    expect(out.every((i) => i.parentFolderId === null)).toBe(true);
  });

  it("returns items unchanged when nothing is orphaned", () => {
    const items = [folder("root", null), form("a", "root")];
    expect(liftOrphans(items)).toEqual(items);
  });
});

// Core is its own workspace; Mentorship is a limited root folder carved out of the Lab load.
describe("loadDriveScopes: Core and Mentorship spaces", () => {
  const doc = (id: string, parentFolderId: string | null): DriveItem => ({
    type: "doc",
    id,
    title: id,
    parentFolderId,
    iconEmoji: null,
    updatedAt: new Date(0),
    href: `/documents/${id}`,
  });

  const CORE: DriveItem[] = [
    folder("coreRoot", null),
    folder("agreements", "coreRoot"),
    doc("template", "agreements"),
    doc("coreNote", "coreRoot"),
    folder("hiringFolder", "coreRoot"),
    folder("hiringForms", "hiringFolder"),
  ];
  const LAB: DriveItem[] = [
    folder("mentorRoot", null),
    doc("mentorNote", "mentorRoot"),
    folder("general", null),
    doc("generalDoc", "general"),
  ];

  const ROOTS = { coreRoot: "coreRoot", mentorRoot: "mentorRoot" };

  function load(opts: { isCore?: boolean; labItems?: DriveItem[]; coreItems?: DriveItem[] } = {}) {
    vi.mocked(loadDriveScope).mockImplementation(async ({ scope }: any) =>
      scope.kind === "Lab" ? (opts.labItems ?? LAB) : scope.kind === "Core" ? (opts.coreItems ?? CORE) : [],
    );
    return loadDriveScopes({
      auth: VIEWER,
      projectWorkspaces: [],
      educationWorkspaces: [],
      canManageAgreements: opts.isCore ?? true,
      isCore: opts.isCore ?? true,
      request: new Request("http://localhost/drive"),
    });
  }

  const ids = (scopes: Awaited<ReturnType<typeof load>>, id: string) =>
    scopes.find((s) => s.id === id)?.items.map((i) => i.id).sort();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(buildLinkedProcessMap).mockResolvedValue(new Map() as any);
    vi.mocked(favoritePageIds).mockResolvedValue(new Set());
    vi.mocked(isImpersonating).mockReturnValue(false);
    vi.mocked(loadSharedWithMe).mockResolvedValue([]);
    vi.mocked(findAllRoots).mockResolvedValue({
      byKey: { core: "coreRoot", mentorship: "mentorRoot" },
      ids: Object.values(ROOTS),
    });
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
  });

  it("loads Core from the Core workspace, lists the root's children at the top level and leaves the root out", async () => {
    const scopes = await load();
    const core = scopes.find((s) => s.id === "core")!;
    expect(loadDriveScope).toHaveBeenCalledWith(expect.objectContaining({ scope: { kind: "Core" } }));
    expect(ids(scopes, "core")).toEqual(["agreements", "coreNote", "hiringFolder", "hiringForms", "template"]);
    expect(core.items.find((i) => i.id === "agreements")?.parentFolderId).toBeNull();
    expect(core.items.find((i) => i.id === "coreNote")?.parentFolderId).toBeNull();
    expect(core.items.find((i) => i.id === "template")?.parentFolderId).toBe("agreements");
  });

  it("shows Hiring as a folder inside Core, not as a drive of its own", async () => {
    const scopes = await load();
    expect(scopes.find((s) => s.id === "hiring")).toBeUndefined();
    const core = scopes.find((s) => s.id === "core")!;
    expect(core.items.find((i) => i.id === "hiringFolder")).toMatchObject({ type: "folder", parentFolderId: null });
    expect(core.items.find((i) => i.id === "hiringForms")?.parentFolderId).toBe("hiringFolder");
  });

  it("points each scope's rootFolderId at its root so New and Move land inside it", async () => {
    const scopes = await load();
    expect(scopes.find((s) => s.id === "core")?.rootFolderId).toBe("coreRoot");
    expect(scopes.find((s) => s.id === "mentorship")?.rootFolderId).toBe("mentorRoot");
  });

  it("labels Core and Mentorship with their audience", async () => {
    const scopes = await load();
    expect(ids(scopes, "mentorship")).toEqual(["mentorNote"]);
    expect(scopes.find((s) => s.id === "core")?.scopeAudience).toBe("Core only");
    expect(scopes.find((s) => s.id === "mentorship")?.scopeAudience).toBe("Mentors");
  });

  it("keeps the Mentorship root and its subtree out of General", async () => {
    const scopes = await load();
    expect(ids(scopes, "lab")).toEqual(["general", "generalDoc"]);
  });

  it("gives a viewer who cannot view the Core root no Core space", async () => {
    vi.mocked(getPageAccess).mockImplementation(async (_u: string, pageId: string) => ({
      canView: pageId === "mentorRoot",
      canEdit: false,
      canComment: false,
    }));
    const scopes = await load({ isCore: false });
    expect(scopes.map((s) => s.id)).toEqual(["mine", "favorites", "shared", "lab", "mentorship"]);
    expect(ids(scopes, "lab")).not.toContain("mentorRoot");
  });

  it("skips a space whose root does not exist yet", async () => {
    vi.mocked(findAllRoots).mockResolvedValue({ byKey: { core: "coreRoot" }, ids: ["coreRoot"] });
    const scopes = await load({ isCore: false });
    expect(scopes.map((s) => s.id)).toEqual(["mine", "favorites", "shared", "lab", "core"]);
  });

  it("creates missing roots for a Core viewer, then re-reads them", async () => {
    vi.mocked(findAllRoots)
      .mockResolvedValueOnce({ byKey: {}, ids: [] })
      .mockResolvedValueOnce({
        byKey: { core: "coreRoot", mentorship: "mentorRoot" },
        ids: Object.values(ROOTS),
      });
    const scopes = await load();
    expect(ensureAllRoots).toHaveBeenCalledWith("viewer");
    expect(scopes.map((s) => s.id)).toEqual(["mine", "favorites", "shared", "lab", "core", "mentorship"]);
  });

  it("never creates roots on behalf of a non-Core viewer", async () => {
    vi.mocked(findAllRoots).mockResolvedValue({ byKey: {}, ids: [] });
    await load({ isCore: false });
    expect(ensureAllRoots).not.toHaveBeenCalled();
  });

  it("does not call ensureAllRoots when every root exists", async () => {
    await load();
    expect(ensureAllRoots).not.toHaveBeenCalled();
  });

  it("still loads Drive when creating roots fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findAllRoots).mockResolvedValue({ byKey: {}, ids: [] });
    vi.mocked(ensureAllRoots).mockRejectedValue(new Error("no core group"));
    const scopes = await load();
    expect(scopes.map((s) => s.id)).toEqual(["mine", "favorites", "shared", "lab"]);
  });

  it("keeps the forms the Core load returns inside Core's space, re-rooting one filed on the root", async () => {
    const coreItems = [
      folder("coreRoot", null),
      folder("agreements", "coreRoot"),
      form("formAtRoot", "coreRoot"),
      form("formInFolder", "agreements"),
    ];
    const labItems = [folder("general", null), form("formElsewhere", "general")];
    const scopes = await load({ coreItems, labItems });
    const core = scopes.find((s) => s.id === "core")!;
    expect(core.items.find((i) => i.id === "formAtRoot")?.parentFolderId).toBeNull();
    expect(core.items.find((i) => i.id === "formInFolder")?.parentFolderId).toBe("agreements");
    expect(core.items.find((i) => i.id === "formElsewhere")).toBeUndefined();
    expect(scopes.find((s) => s.id === "lab")!.items.some((i) => i.id === "formElsewhere")).toBe(true);
    expect(scopes.find((s) => s.id === "lab")!.items.some((i) => i.id === "formInFolder")).toBe(false);
  });

  it("does not load the Core workspace when only the Lab is asked for", async () => {
    vi.mocked(loadDriveScope).mockResolvedValue([]);
    await loadDriveScopeContents(
      { auth: VIEWER, projectWorkspaces: [], educationWorkspaces: [], canManageAgreements: true, isCore: true, request: new Request("http://localhost/drive") },
      ["lab"],
    );
    expect(vi.mocked(loadDriveScope).mock.calls.map(([o]: any) => o.scope.kind)).toEqual(["Lab"]);
  });
});

describe("loadDriveScopes: Shared with me space", () => {
  const shared = (id: string): DriveItem => ({
    type: "doc",
    id,
    title: id,
    parentFolderId: null,
    iconEmoji: null,
    updatedAt: new Date(0),
    href: `/documents/${id}`,
    sharedBy: { name: "Alice Ng" },
    sharedAt: new Date(0),
    sharedWithMe: true,
  });

  function load(opts: { isCore?: boolean } = {}) {
    vi.mocked(loadDriveScope).mockResolvedValue([]);
    return loadDriveScopes({
      auth: VIEWER,
      projectWorkspaces: [],
      educationWorkspaces: [],
      canManageAgreements: false,
      isCore: opts.isCore ?? false,
      request: new Request("http://localhost/drive"),
    });
  }

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(buildLinkedProcessMap).mockResolvedValue(new Map() as any);
    vi.mocked(favoritePageIds).mockResolvedValue(new Set());
    vi.mocked(isImpersonating).mockReturnValue(false);
    vi.mocked(findAllRoots).mockResolvedValue({ byKey: {}, ids: [] } as any);
    vi.mocked(loadSharedWithMe).mockResolvedValue([]);
  });

  it("sits right after Favorites", async () => {
    const scopes = await load();
    expect(scopes.slice(0, 4).map((s) => s.id)).toEqual(["mine", "favorites", "shared", "lab"]);
    expect(scopes.find((s) => s.id === "shared")?.label).toBe("Shared with me");
  });

  it("carries the loader's items through, tagging favorites", async () => {
    vi.mocked(loadSharedWithMe).mockResolvedValue([shared("a"), shared("b")]);
    vi.mocked(favoritePageIds).mockResolvedValue(new Set(["b"]));
    const items = (await load()).find((s) => s.id === "shared")!.items;
    expect(items.map((i) => [i.id, i.favorited ?? false])).toEqual([
      ["a", false],
      ["b", true],
    ]);
    expect(items[0]).toMatchObject({ sharedBy: { name: "Alice Ng" }, sharedWithMe: true });
  });

  it("is still present, empty, for a Core viewer with nothing shared by name", async () => {
    const shared = (await load({ isCore: true })).find((s) => s.id === "shared");
    expect(shared).toBeDefined();
    expect(shared?.items).toEqual([]);
  });

  it("loads nothing while an admin is impersonating", async () => {
    vi.mocked(isImpersonating).mockReturnValue(true);
    vi.mocked(loadSharedWithMe).mockResolvedValue([shared("a")]);
    const scope = (await load()).find((s) => s.id === "shared");
    expect(scope?.items).toEqual([]);
    expect(loadSharedWithMe).not.toHaveBeenCalled();
  });
});

describe("favoriteSpaceItems", () => {
  const doc = (id: string, parentFolderId: string | null): DriveItem => ({
    type: "doc",
    id,
    title: id,
    parentFolderId,
    iconEmoji: null,
    updatedAt: new Date(0),
    href: `/documents/${id}`,
  });

  it("lists favorited items from every pool, lifted to the top level, tagged favorited", () => {
    const items = favoriteSpaceItems(
      [[doc("a", null), doc("b", "deep"), folder("deep", null)], [doc("c", "elsewhere")]],
      new Set(["b", "c"]),
    );
    expect(items).toEqual([
      { ...doc("b", null), favorited: true },
      { ...doc("c", null), favorited: true },
    ]);
  });

  it("brings a favorited folder's whole subtree along, in place, so it can be browsed", () => {
    const items = favoriteSpaceItems(
      [[folder("f", "parent"), folder("parent", null), folder("sub", "f"), doc("d", "sub"), doc("x", null)]],
      new Set(["f"]),
    );
    expect(items.map((i) => [i.id, i.parentFolderId, i.favorited ?? false])).toEqual([
      ["f", null, true],
      ["sub", "f", false],
      ["d", "sub", false],
    ]);
  });

  it("keeps a favorite nested when its parent is along, and lists an id once across pools", () => {
    const pool = [folder("f", null), doc("d", "f")];
    const items = favoriteSpaceItems([pool, pool], new Set(["f", "d"]));
    expect(items.map((i) => [i.id, i.parentFolderId, i.favorited])).toEqual([
      ["f", null, true],
      ["d", "f", true],
    ]);
  });

  it("orders top-level favorites by the favorites order, not pool order", () => {
    const items = favoriteSpaceItems([[doc("a", null), doc("b", null), doc("c", null)]], new Set(["c", "a", "b"]));
    expect(items.map((i) => i.id)).toEqual(["c", "a", "b"]);
  });

  it("is empty without favorites", () => {
    expect(favoriteSpaceItems([[doc("a", null)]], new Set())).toEqual([]);
  });
});

describe("loadDriveScopes: Favorites space", () => {
  const item = (id: string, parentFolderId: string | null = null): DriveItem => ({
    type: "doc",
    id,
    title: id,
    parentFolderId,
    iconEmoji: null,
    updatedAt: new Date(0),
    href: `/documents/${id}`,
  });

  function load() {
    return loadDriveScopes({
      auth: VIEWER,
      projectWorkspaces: [{ key: "p1", label: "Project One", kind: "project" }],
      educationWorkspaces: [],
      canManageAgreements: false,
      isCore: false,
      request: new Request("http://localhost/drive"),
    });
  }

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(buildLinkedProcessMap).mockResolvedValue(new Map() as any);
    vi.mocked(favoritePageIds).mockResolvedValue(new Set(["mine-doc", "lab-doc", "proj-doc"]));
    vi.mocked(isImpersonating).mockReturnValue(false);
    vi.mocked(findAllRoots).mockResolvedValue({ byKey: {}, ids: [] } as any);
    vi.mocked(loadSharedWithMe).mockResolvedValue([]);
    vi.mocked(loadDriveScope).mockImplementation(async ({ scope }: any) => {
      if (scope.kind === "Member") return [item("mine-doc"), item("mine-other")];
      if (scope.kind === "Lab") return [item("lab-doc", "some-folder"), folder("some-folder", null)];
      if (scope.kind === "Project") return [item("proj-doc")];
      return [];
    });
  });

  it("sits right under My Drive and gathers favorites from My Drive, the Lab and projects", async () => {
    const scopes = await load();
    expect(scopes.slice(0, 2).map((s) => s.id)).toEqual(["mine", "favorites"]);
    const favorites = scopes.find((s) => s.id === "favorites")!;
    expect(favorites.label).toBe("Favorites");
    expect(favorites.items.map((i) => [i.id, i.parentFolderId, i.favorited])).toEqual([
      ["mine-doc", null, true],
      ["lab-doc", null, true],
      ["proj-doc", null, true],
    ]);
  });

  it("is empty while an admin is impersonating", async () => {
    vi.mocked(isImpersonating).mockReturnValue(true);
    expect((await load()).find((s) => s.id === "favorites")?.items).toEqual([]);
  });
});

// The Lab load is the slow leg; everything that doesn't need its items starts
// alongside it instead of after it.
describe("loadDriveScopes: what starts without waiting for the Lab load", () => {
  const ROOTS = { core: "coreRoot", mentorship: "mentorRoot" };
  const folderItem = (id: string, parentFolderId: string | null): DriveItem => ({
    type: "folder",
    id,
    title: id,
    parentFolderId,
    iconEmoji: null,
    updatedAt: new Date(0),
    href: `/documents/${id}`,
  });

  let coreItems: DriveItem[] = [];
  let labResolve: ((items: DriveItem[]) => void) | undefined;
  const finishLab = async (items: DriveItem[]) => {
    await vi.waitFor(() => expect(labResolve).toBeDefined());
    labResolve!(items);
  };

  function start(opts: { isCore?: boolean; projects?: string[]; core?: DriveItem[]; withOwners?: boolean } = {}) {
    const isCore = opts.isCore ?? true;
    labResolve = undefined;
    coreItems = opts.core ?? [];
    vi.mocked(loadDriveScope).mockImplementation(({ scope }: any) =>
      scope.kind === "Lab"
        ? new Promise<DriveItem[]>((resolve) => (labResolve = resolve))
        : scope.kind === "Core"
          ? Promise.resolve(coreItems)
          : Promise.resolve([]),
    );
    return loadDriveScopes({
      auth: VIEWER,
      projectWorkspaces: (opts.projects ?? []).map((key) => ({ key, label: key, kind: "project" as const })),
      educationWorkspaces: [{ key: "off1", label: "Offering", kind: "education" as const }],
      canManageAgreements: isCore,
      isCore,
      withOwners: opts.withOwners,
      request: new Request("http://localhost/drive"),
    });
  }

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(buildLinkedProcessMap).mockResolvedValue(new Map() as any);
    vi.mocked(favoritePageIds).mockResolvedValue(new Set());
    vi.mocked(isImpersonating).mockReturnValue(false);
    vi.mocked(loadSharedWithMe).mockResolvedValue([]);
    vi.mocked(findAllRoots).mockResolvedValue({ byKey: ROOTS, ids: Object.values(ROOTS) });
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
  });

  it("checks the roots while the Lab load is pending", async () => {
    const pending = start();
    await vi.waitFor(() => {
      expect(getPageAccess).toHaveBeenCalledTimes(2);
    });
    await finishLab([]);
    await pending;
  });

  it("loads every project and offering alongside the Lab", async () => {
    const pending = start({ projects: ["p1", "p2"] });
    await vi.waitFor(() => {
      const kinds = vi.mocked(loadDriveScope).mock.calls.map(([o]: any) => o.scope.kind);
      expect(kinds.sort()).toEqual(["Core", "EducationOffering", "Lab", "Member", "Project", "Project"]);
    });
    await finishLab([]);
    await pending;
  });

  const loadsFor = (kind: string) =>
    vi.mocked(loadDriveScope).mock.calls.map(([o]: any) => o).filter((o: any) => o.scope.kind === kind);

  it("passes the process linkage map to the project and education loads", async () => {
    const map = new Map([["f", { label: "L", href: "/h" }]]);
    vi.mocked(buildLinkedProcessMap).mockResolvedValue(map as any);
    const pending = start({ projects: ["p1"] });
    await finishLab([]);
    await pending;
    expect(loadsFor("Project")[0].linkedProcessMap).toBe(map);
    expect(loadsFor("EducationOffering")[0].linkedProcessMap).toBe(map);
  });

  it("shows each form where its load put it: General, or inside Core's space", async () => {
    const pending = start({
      core: [folderItem("coreRoot", null), folderItem("coreFolder", "coreRoot"), form("inCore", "coreFolder")],
    });
    await vi.waitFor(() => expect(loadDriveScope).toHaveBeenCalled());
    await finishLab([
      folderItem("mentorRoot", null),
      folderItem("general", null),
      form("unfiled", null),
      form("inGeneral", "general"),
    ]);
    const scopes = await pending;
    const ids = (id: string) => scopes.find((s) => s.id === id)!.items.map((i) => i.id).sort();

    expect(ids("lab")).toEqual(["general", "inGeneral", "unfiled"]);
    expect(ids("core")).toEqual(["coreFolder", "inCore"]);
  });

  it("marks a project row editable only for members, and never movable or deletable", async () => {
    vi.mocked(isProjectMember).mockImplementation((async (_u: string, pid: string) => pid === "p1") as never);
    const pending = start({ isCore: false, projects: ["p1", "p2"] });
    await finishLab([]);
    const rows = (await pending).find((s) => s.id === "projects")!.items;
    expect(rows.find((i) => i.id === "p1")?.can).toEqual({ edit: true, organize: false, delete: false, share: false });
    expect(rows.find((i) => i.id === "p2")?.can?.edit).toBe(false);
  });

  it("keeps a project row editable for Core once the project has ended, and read-only for team members and earlier-term members", async () => {
    spaces.projects = {
      ended: { archived: true, earlierOnly: false, pastReader: true },
      earlier: { archived: false, earlierOnly: true, pastReader: true },
    };
    try {
      vi.mocked(isProjectMember).mockResolvedValue(true);
      const pending = start({ isCore: true, projects: ["ended", "earlier", "now"] });
      await finishLab([]);
      const rows = (await pending).find((s) => s.id === "projects")!.items;
      expect(rows.find((i) => i.id === "ended")?.can?.edit).toBe(true);
      expect(rows.find((i) => i.id === "earlier")?.can?.edit).toBe(true);
      expect(rows.find((i) => i.id === "now")?.can?.edit).toBe(true);
      vi.mocked(isProjectMember).mockResolvedValue(true);
      const member = start({ isCore: false, projects: ["ended", "earlier", "now"] });
      await finishLab([]);
      const memberRows = (await member).find((s) => s.id === "projects")!.items;
      expect(memberRows.map((i) => [i.id, i.can?.edit])).toEqual([["ended", false], ["earlier", false], ["now", true]]);
    } finally {
      spaces.projects = {};
    }
  });

  it("makes a course row read-only once the course has ended", async () => {
    spaces.offerings = { off1: { archived: true, pastReader: true, instructor: true } };
    try {
      const { isOfferingManager } = await import("~/lib/offering-manager.server");
      vi.mocked(isOfferingManager).mockResolvedValue(true);
      const pending = start({ isCore: false });
      await finishLab([]);
      expect((await pending).find((s) => s.id === "education")!.items.find((i) => i.id === "off1")?.can?.edit).toBe(false);
    } finally {
      spaces.offerings = {};
    }
  });

  it("names item owners only when asked", async () => {
    const owners = await import("~/drive/lib/item-owners.server");
    vi.mocked(owners.withOwnerNames).mockClear();
    const plain = start({ isCore: false });
    await finishLab([]);
    await plain;
    expect(owners.withOwnerNames).not.toHaveBeenCalled();
    const named = start({ isCore: false, withOwners: true });
    await finishLab([]);
    await named;
    expect(owners.withOwnerNames).toHaveBeenCalledTimes(1);
  });

  it("keeps General's forms for a viewer who isn't Core", async () => {
    const pending = start({ isCore: false });
    await vi.waitFor(() => expect(loadDriveScope).toHaveBeenCalled());
    await finishLab([form("unfiled", null)]);
    const scopes = await pending;
    expect(scopes.find((s) => s.id === "lab")!.items.map((i) => i.id)).toEqual(["unfiled"]);
  });

  it("keeps a form inside Core's space for a viewer who can open the Core root", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true });
    const pending = start({ isCore: false, core: [folderItem("coreRoot", null), form("inCore", "coreRoot")] });
    await vi.waitFor(() => expect(loadDriveScope).toHaveBeenCalled());
    await finishLab([]);
    const scopes = await pending;
    expect(scopes.find((s) => s.id === "core")!.items.map((i) => i.id)).toEqual(["inCore"]);
  });

  it("tags a form favorite like a doc", async () => {
    vi.mocked(favoritePageIds).mockResolvedValue(new Set(["unfiled"]));
    const pending = start();
    await vi.waitFor(() => expect(loadDriveScope).toHaveBeenCalled());
    await finishLab([form("unfiled", null)]);
    const scopes = await pending;
    expect(scopes.find((s) => s.id === "lab")!.items[0]).toMatchObject({ id: "unfiled", favorited: true });
  });

  it("builds spaces in registry order however the root checks finish", async () => {
    vi.mocked(getPageAccess).mockImplementation(
      (async (_u: string, rootId: string) =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ canView: true, canEdit: true, canComment: true }), rootId === "coreRoot" ? 20 : 1),
        )) as never,
    );
    const pending = start({ core: [folderItem("coreRoot", null)] });
    await vi.waitFor(() => expect(loadDriveScope).toHaveBeenCalled());
    await finishLab([folderItem("mentorRoot", null)]);
    expect((await pending).map((s) => s.id)).toEqual(["mine", "favorites", "shared", "lab", "education", "core", "mentorship"]);
  });
});

describe("loading one drive at a time", () => {
  const item = (id: string, parentFolderId: string | null = null): DriveItem => ({
    type: "doc",
    id,
    title: id,
    parentFolderId,
    iconEmoji: null,
    updatedAt: new Date(0),
    href: `/documents/${id}`,
  });
  const args = (over: Record<string, unknown> = {}) => ({
    auth: VIEWER,
    projectWorkspaces: [{ key: "mine1", label: "Mine", kind: "project" as const }],
    otherProjectWorkspaces: [{ key: "other1", label: "Other", kind: "project" as const }],
    educationWorkspaces: [{ key: "course1", label: "Course", kind: "education" as const }],
    canManageAgreements: true,
    isCore: true,
    request: new Request("http://localhost/drive"),
    ...over,
  });
  const kindsLoaded = () => vi.mocked(loadDriveScope).mock.calls.map(([o]: any) => `${o.scope.kind}:${o.scope.projectId ?? o.scope.offeringId ?? ""}`).sort();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(buildLinkedProcessMap).mockResolvedValue(new Map() as any);
    vi.mocked(favoritePageIds).mockResolvedValue(new Set());
    vi.mocked(isImpersonating).mockReturnValue(false);
    vi.mocked(loadSharedWithMe).mockResolvedValue([item("shared-doc")]);
    vi.mocked(findAllRoots).mockResolvedValue({
      byKey: { core: "coreRoot", mentorship: "mentorRoot" },
      ids: ["coreRoot", "mentorRoot"],
    });
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
    vi.mocked(loadDriveScope).mockImplementation(async ({ scope }: any) => {
      if (scope.kind === "Member") return [item("mine-doc")];
      if (scope.kind === "Lab") return [folder("mentorRoot", null), item("mentor-note", "mentorRoot"), item("lab-doc")];
      if (scope.kind === "Core") return [folder("coreRoot", null), item("core-note", "coreRoot")];
      if (scope.kind === "Project") return [item(`${scope.projectId}-doc`)];
      return [item("course-doc")];
    });
  });

  it("lists every drive the viewer has without loading any of them", async () => {
    const list = await loadDriveScopeList(args());
    expect(list.map((s) => s.id)).toEqual(["mine", "favorites", "shared", "lab", "projects", "projects-all", "education", "core", "mentorship"]);
    expect(list.every((s) => s.items.length === 0 && s.loaded === false)).toBe(true);
    expect(loadDriveScope).not.toHaveBeenCalled();
    expect(loadSharedWithMe).not.toHaveBeenCalled();
  });

  it("keeps what the drive list needs: names, audience and a process root's folder", async () => {
    const list = await loadDriveScopeList(args());
    expect(list.find((s) => s.id === "core")).toMatchObject({ label: "Core", rootFolderId: "coreRoot", scopeAudience: "Core only" });
    expect(list.find((s) => s.id === "projects-all")).toMatchObject({ label: "All projects" });
  });

  it("leaves out All projects when the viewer is on every project, and Projects when on none", async () => {
    expect((await loadDriveScopeList(args({ otherProjectWorkspaces: [] }))).map((s) => s.id)).not.toContain("projects-all");
    expect((await loadDriveScopeList(args({ projectWorkspaces: [] }))).map((s) => s.id)).not.toContain("projects");
  });

  it("loads only My Drive for My Drive", async () => {
    const [mine] = await loadDriveScopeContents(args(), ["mine"]);
    expect(mine.items.map((i) => i.id)).toEqual(["mine-doc"]);
    expect(kindsLoaded()).toEqual(["Member:"]);
    expect(loadSharedWithMe).not.toHaveBeenCalled();
  });

  it("loads only the viewer's own projects for Projects, and the others for All projects", async () => {
    const [projects] = await loadDriveScopeContents(args(), ["projects"]);
    expect(kindsLoaded()).toEqual(["Project:mine1"]);
    expect(projects.items.map((i) => i.id).sort()).toEqual(["mine1", "mine1-doc"]);
    vi.mocked(loadDriveScope).mockClear();
    const [all] = await loadDriveScopeContents(args(), ["projects-all"]);
    expect(kindsLoaded()).toEqual(["Project:other1"]);
    expect(all.items.map((i) => i.id).sort()).toEqual(["other1", "other1-doc"]);
  });

  it("loads the Lab once for the Lab and Mentorship together, and Core from its own workspace", async () => {
    const out = await loadDriveScopeContents(args(), ["lab", "mentorship", "core"]);
    expect(kindsLoaded()).toEqual(["Core:", "Lab:"]);
    expect(out.map((s) => s.id)).toEqual(["lab", "core", "mentorship"]);
    expect(out.find((s) => s.id === "core")!.items.map((i) => i.id)).toEqual(["core-note"]);
    expect(out.find((s) => s.id === "mentorship")!.items.map((i) => i.id)).toEqual(["mentor-note"]);
    expect(out.find((s) => s.id === "lab")!.items.map((i) => i.id)).toEqual(["lab-doc"]);
  });

  it("loads only the Core workspace for Core", async () => {
    await loadDriveScopeContents(args(), ["core"]);
    expect(kindsLoaded()).toEqual(["Core:"]);
  });

  it("builds Favorites from the Core workspace when a favorite lives there", async () => {
    vi.mocked(favoritePageIds).mockResolvedValue(new Set(["core-note"]));
    vi.mocked(favoritePageWorkspaces).mockResolvedValue({ member: false, lab: false, core: true, projects: new Set(), offerings: new Set() });
    const [favorites] = await loadDriveScopeContents(args(), ["favorites"]);
    expect(kindsLoaded()).toEqual(["Core:"]);
    expect(favorites.items.map((i) => i.id)).toEqual(["core-note"]);
  });

  it("loads only Education for Education", async () => {
    await loadDriveScopeContents(args(), ["education"]);
    expect(kindsLoaded()).toEqual(["EducationOffering:course1"]);
  });

  it("dates a project's row by the newest change inside it, nested folders included", async () => {
    vi.mocked(loadDriveScope).mockImplementation(async ({ scope }: any) =>
      scope.kind === "Project"
        ? [
            { ...item("old"), updatedAt: new Date("2026-11-01T00:00:00Z") },
            folder("sub", null),
            { ...item("deep", "sub"), updatedAt: new Date("2026-12-05T00:00:00Z") },
          ]
        : [],
    );
    const [projects] = await loadDriveScopeContents(args(), ["projects"]);
    expect(projects.items.find((i) => i.id === "mine1")?.updatedAt).toEqual(new Date("2026-12-05T00:00:00Z"));
  });

  it("gives an empty project's row no date", async () => {
    vi.mocked(loadDriveScope).mockResolvedValue([]);
    const [projects] = await loadDriveScopeContents(args(), ["projects"]);
    expect(projects.items.find((i) => i.id === "mine1")?.updatedAt.getTime()).toBe(0);
  });

  it("returns nothing for a drive the viewer does not have", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false });
    expect(await loadDriveScopeContents(args({ isCore: false }), ["core"])).toEqual([]);
    expect(await loadDriveScopeContents(args(), ["nope"])).toEqual([]);
  });

  it("builds Favorites from only the drives the favorites live in", async () => {
    vi.mocked(favoritePageIds).mockResolvedValue(new Set(["mine-doc", "other1-doc"]));
    vi.mocked(favoritePageWorkspaces).mockResolvedValue({ member: true, lab: false, core: false, projects: new Set(["other1"]), offerings: new Set() });
    const [favorites] = await loadDriveScopeContents(args(), ["favorites"]);
    expect(kindsLoaded()).toEqual(["Member:", "Project:other1"]);
    expect(favorites.items.map((i) => i.id).sort()).toEqual(["mine-doc", "other1-doc"]);
  });

  it("does not look up favorite workspaces for another drive", async () => {
    await loadDriveScopeContents(args(), ["mine"]);
    expect(favoritePageWorkspaces).not.toHaveBeenCalled();
  });

  it("still loads everything for the move picker", async () => {
    const all = await loadDriveScopes(args());
    expect(kindsLoaded()).toEqual(["Core:", "EducationOffering:course1", "Lab:", "Member:", "Project:mine1", "Project:other1"]);
    expect(all.find((s) => s.id === "projects")!.items.map((i) => i.id)).toContain("mine1-doc");
    expect(all.every((s) => s.loaded === undefined)).toBe(true);
  });

  it("loads nothing personal while an admin is impersonating", async () => {
    vi.mocked(isImpersonating).mockReturnValue(true);
    const [mine] = await loadDriveScopeContents(args(), ["mine"]);
    expect(mine.items).toEqual([]);
    expect(loadDriveScope).not.toHaveBeenCalled();
  });
});
