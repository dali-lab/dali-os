import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectPartnerToPortal: vi.fn(),
}));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302 })) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/drive/lib/space-data.server", () => ({ loadSpacesColumn: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/drive/lib/drive-scopes.server", () => ({
  loadDriveScopeList: vi.fn(),
  loadDriveScopeContents: vi.fn(),
}));
vi.mock("~/drive/lib/drive-roots.server", () => ({ findHiringFolder: vi.fn() }));
vi.mock("~/drive/lib/drive-hub.server", () => ({
  loadProjectWorkspaceGroups: vi.fn(),
  loadEducationWorkspaces: vi.fn(),
  loadAllDocTags: vi.fn(),
  loadItemTagIds: vi.fn(),
}));

import { requireAuth, redirectPartnerToPortal } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { loadSpacesColumn } from "~/drive/lib/space-data.server";
import { loadDriveScopeContents, loadDriveScopeList } from "~/drive/lib/drive-scopes.server";
import {
  loadProjectWorkspaceGroups,
  loadEducationWorkspaces,
  loadAllDocTags,
  loadItemTagIds,
} from "~/drive/lib/drive-hub.server";
import { findHiringFolder } from "~/drive/lib/drive-roots.server";
import { loader } from "~/routes/drive.hub";

const AUTH = { ok: true, user: { sub: "u1" } };
const ROLES = { isLabMember: true, isCore: false, hasAlumniView: false, canViewForms: true };
const DRIVES = ["mine", "favorites", "shared", "lab", "projects", "projects-all", "education"].map((id) => ({ id, items: [], loaded: false }));
const filled = (id: string, ids: string[]) => ({ id, items: ids.map((i) => ({ id: i })), loaded: undefined });
const run = (url = "http://localhost/drive") => loader({ request: new Request(url) } as never) as Promise<any>;
const thrown = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error("did not throw");
    },
    (e) => e as Response,
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue(AUTH as never);
  vi.mocked(redirectPartnerToPortal).mockResolvedValue(null as never);
  vi.mocked(getUserRoles).mockResolvedValue(ROLES as never);
  vi.mocked(resolveTermFilter).mockResolvedValue({ isAll: false, termId: "t1", terms: [], selected: null } as never);
  vi.mocked(loadProjectWorkspaceGroups).mockResolvedValue({ mine: [{ key: "p1" }], others: [{ key: "p2" }] } as never);
  vi.mocked(loadEducationWorkspaces).mockResolvedValue([{ key: "o1" }] as never);
  vi.mocked(loadDriveScopeList).mockResolvedValue(DRIVES as never);
  vi.mocked(loadDriveScopeContents).mockImplementation(async (_a, ids) => ids.map((id) => filled(id, [`${id}-doc`])) as never);
  vi.mocked(loadItemTagIds).mockResolvedValue({ "lab-doc": ["t1"] });
  vi.mocked(loadAllDocTags).mockResolvedValue([{ id: "t1" }] as never);
});

describe("drive hub loader: spaces", () => {
  const COLUMN = { showCore: false, projects: [], allProjectsCount: 0, courses: [], allCoursesCount: 0, pastCount: 0 };

  it("sends the spaces column for the viewer and term, and asks for owner names", async () => {
    vi.mocked(loadSpacesColumn).mockResolvedValue(COLUMN as never);
    const data = await run();
    expect(data.spaces).toEqual(COLUMN);
    expect(loadSpacesColumn).toHaveBeenCalledWith({ userId: "u1", isCore: false, termId: "t1" });
    expect(vi.mocked(loadDriveScopeList).mock.calls[0][0]).toMatchObject({ withOwners: true });
  });

  it("keeps the library route without the spaces column", async () => {
    vi.mocked(findHiringFolder).mockResolvedValue("hiring-folder");
    const data = await run("http://localhost/hiring/library?scope=core&folder=hiring-folder");
    expect(data.spaces).toBeNull();
    expect(loadSpacesColumn).not.toHaveBeenCalled();
  });
});

describe("drive hub loader", () => {
  it("returns the drive list and tags, loading no drive's contents at the chooser", async () => {
    const data = await run();
    expect(data).toMatchObject({
      driveScopes: DRIVES,
      allTags: [{ id: "t1" }],
      itemTagIds: {},
      canManageAgreements: false,
      hasAlumniView: false,
      viewerId: "u1",
    });
    expect(loadDriveScopeContents).not.toHaveBeenCalled();
    expect(loadItemTagIds).not.toHaveBeenCalled();
  });

  it("sends an unknown drive to Drive Home", async () => {
    const res = await thrown(run("http://localhost/drive?scope=me"));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/drive");
  });

  it("fills only the open drive, from the URL, and leaves the rest as the bare list", async () => {
    const data = await run("http://localhost/drive?scope=lab");
    expect(loadDriveScopeContents).toHaveBeenCalledTimes(1);
    expect(vi.mocked(loadDriveScopeContents).mock.calls[0][1]).toEqual(["lab"]);
    expect(data.driveScopes.map((s: any) => [s.id, s.items.length, s.loaded])).toEqual([
      ["mine", 0, false],
      ["favorites", 0, false],
      ["shared", 0, false],
      ["lab", 1, undefined],
      ["projects", 0, false],
      ["projects-all", 0, false],
      ["education", 0, false],
    ]);
    expect(data.itemTagIds).toEqual({ "lab-doc": ["t1"] });
    expect(loadItemTagIds).toHaveBeenCalledWith([expect.objectContaining({ id: "lab" })]);
  });

  it("opens a deep link to a folder in a drive that is not the first", async () => {
    vi.mocked(loadDriveScopeContents).mockResolvedValue([filled("education", ["course-folder", "course-doc"])] as never);
    const data = await run("http://localhost/drive?scope=education&folder=course-folder");
    expect(data.driveScopes.find((s: any) => s.id === "education").items.map((i: any) => i.id)).toEqual(["course-folder", "course-doc"]);
    expect(data.driveScopes.find((s: any) => s.id === "mine").items).toEqual([]);
  });

  it("sends a drive the viewer does not have to Drive Home, loading nothing from it", async () => {
    const res = await thrown(run("http://localhost/drive?scope=core"));
    expect(res.headers.get("Location")).toBe("/drive");
    expect(loadDriveScopeContents).not.toHaveBeenCalled();
  });

  it("opens the Hiring folder in Core from the library route without a scope in the URL", async () => {
    vi.mocked(findHiringFolder).mockResolvedValue("hiring-folder");
    const res = await thrown(run("http://localhost/hiring/library"));
    expect(res.headers.get("Location")).toBe("/hiring/library?scope=core&folder=hiring-folder");
    expect(loadDriveScopeContents).not.toHaveBeenCalled();
  });

  it("sends an old link to the Hiring drive to the Hiring folder in Core, keeping the rest of the address", async () => {
    vi.mocked(findHiringFolder).mockResolvedValue("hiring-folder");
    const res = await thrown(run("http://localhost/drive?scope=hiring&select=x"));
    expect(res.headers.get("Location")).toBe("/drive?scope=core&select=x&folder=hiring-folder");
  });

  it("falls back to the Core drive when Hiring has no folder yet", async () => {
    vi.mocked(findHiringFolder).mockResolvedValue(null);
    const res = await thrown(run("http://localhost/drive?scope=hiring"));
    expect(res.headers.get("Location")).toBe("/drive?scope=core");
  });

  it("sends a link to a folder in a project the viewer is not on to All projects", async () => {
    vi.mocked(loadDriveScopeContents).mockImplementation(async (_a, ids) =>
      ids.map((id) => filled(id, id === "projects-all" ? ["other-folder"] : ["mine-folder"])) as never,
    );
    const res = await thrown(run("http://localhost/drive?scope=projects&folder=other-folder&select=x"));
    expect(res.headers.get("Location")).toBe("/drive?scope=projects-all&folder=other-folder&select=x");
  });

  it("sends it there too when the viewer has no project this term", async () => {
    vi.mocked(loadDriveScopeList).mockResolvedValue(DRIVES.filter((d) => d.id !== "projects") as never);
    vi.mocked(loadDriveScopeContents).mockImplementation(async (_a, ids) => ids.map((id) => filled(id, ["other-folder"])) as never);
    const res = await thrown(run("http://localhost/drive?scope=projects&folder=other-folder&select=x"));
    expect(res.headers.get("Location")).toBe("/drive?scope=projects-all&folder=other-folder&select=x");
    const gone = await thrown(run("http://localhost/drive?scope=projects&folder=no-such-folder"));
    expect(gone.headers.get("Location")).toBe("/drive");
  });

  it("keeps a link to a folder in the viewer's own project where it is", async () => {
    vi.mocked(loadDriveScopeContents).mockResolvedValue([filled("projects", ["mine-folder"])] as never);
    const data = await run("http://localhost/drive?scope=projects&folder=mine-folder");
    expect(data.driveScopes.find((s: any) => s.id === "projects").items).toHaveLength(1);
    expect(loadDriveScopeContents).toHaveBeenCalledTimes(1);
  });

  it.each(["projects", "projects-all", "education"])("stays in %s when the picked term has nothing in it", async (scope) => {
    vi.mocked(loadDriveScopeList).mockResolvedValue(DRIVES.filter((d) => d.id !== scope) as never);
    const data = await run(`http://localhost/drive?scope=${scope}&term=t9`);
    expect(data.driveScopes.map((s: any) => s.id)).not.toContain(scope);
  });

  it("still sends any other missing drive Home when a term is picked", async () => {
    const res = await thrown(run("http://localhost/drive?scope=core&term=t9"));
    expect(res.headers.get("Location")).toBe("/drive");
  });

  it("tells the client when the viewer is an alum", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ ...ROLES, hasAlumniView: true } as never);
    expect(await run()).toMatchObject({ hasAlumniView: true });
  });

  it("redirects an anonymous visitor, a non-member and a partner before reading anything else", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect(await thrown(run())).toBeInstanceOf(Response);
    vi.mocked(requireAuth).mockResolvedValue(AUTH as never);
    vi.mocked(getUserRoles).mockResolvedValue({ ...ROLES, isLabMember: false } as never);
    expect((await thrown(run())).headers.get("Location")).toBe("/portal");
    const partner = new Response(null, { status: 302 });
    vi.mocked(redirectPartnerToPortal).mockResolvedValue(partner as never);
    expect(await thrown(run())).toBe(partner);

    expect(loadDriveScopeList).not.toHaveBeenCalled();
    expect(loadAllDocTags).not.toHaveBeenCalled();
  });

  it("hands the drive loads the viewer's session, term, own projects, other projects and courses", async () => {
    await run("http://localhost/drive?scope=lab");
    const viewer = { userId: "u1", isCore: false, termId: "t1" };
    expect(loadProjectWorkspaceGroups).toHaveBeenCalledWith(viewer);
    expect(loadEducationWorkspaces).toHaveBeenCalledWith(viewer);
    const args = expect.objectContaining({
      auth: AUTH,
      projectWorkspaces: [{ key: "p1" }],
      otherProjectWorkspaces: [{ key: "p2" }],
      educationWorkspaces: [{ key: "o1" }],
      isCore: false,
    });
    expect(loadDriveScopeList).toHaveBeenCalledWith(args);
    expect(vi.mocked(loadDriveScopeContents).mock.calls[0][0]).toEqual(args);
  });

  it("drops the term gate under All terms", async () => {
    vi.mocked(resolveTermFilter).mockResolvedValue({ isAll: true, termId: "ignored", terms: [], selected: null } as never);
    await run();
    expect(loadProjectWorkspaceGroups).toHaveBeenCalledWith(expect.objectContaining({ termId: null }));
  });

  it("loads no upcoming or recent strip; those live in the sidebar", async () => {
    const data = await run();
    expect(data).not.toHaveProperty("home");
    expect(data).not.toHaveProperty("homeEnabled");
  });

  it("loads the tags alongside the drive list rather than after it", async () => {
    let finishList!: () => void;
    vi.mocked(loadDriveScopeList).mockImplementation(() => new Promise((resolve) => (finishList = () => resolve(DRIVES as never))));
    const pending = run();
    await vi.waitFor(() => expect(loadAllDocTags).toHaveBeenCalled());
    finishList();
    await pending;
  });
});

describe("places that are not drives", () => {
  it("lets Past and Trash load from their address, and sends an unknown one to Drive Home", async () => {
    await expect(run("http://localhost/drive?scope=trash")).resolves.toBeDefined();
    await expect(run("http://localhost/drive?scope=past")).resolves.toBeDefined();
    const res = await thrown(run("http://localhost/drive?scope=me"));
    expect(res.headers.get("Location")).toBe("/drive");
  });
});
