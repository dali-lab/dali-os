import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getPageAccess: vi.fn(),
  getUserRoles: vi.fn(),
  canEditProject: vi.fn(),
  canManageSharing: vi.fn(),
  isReadOnlySpace: vi.fn(),
  projectSpaceState: vi.fn(),
}));

vi.mock("~/lib/space-access.server", () => ({ isReadOnlySpace: m.isReadOnlySpace, projectSpaceState: m.projectSpaceState }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: m.getPageAccess }));
vi.mock("~/lib/roles", () => ({ getUserRoles: m.getUserRoles }));
vi.mock("~/lib/project-access.server", () => ({ canEditProject: m.canEditProject }));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: m.canManageSharing }));

import { lockedOutByLimitedFolder, pageCapabilities, projectEditorUpgrade } from "../item-access.server";

const lab = { id: "p1", workspaceType: "Lab", workspaceId: null, createdById: "author" } as const;
const project = { id: "p1", workspaceType: "Project", workspaceId: "pr1", createdById: "author" } as const;
const editor = { canView: true, canEdit: true, canComment: true, sources: [], limited: false };
const viewer = { canView: true, canEdit: false, canComment: true, sources: [], limited: false };
const denied = { canView: false, canEdit: false, canComment: false, sources: [] };

beforeEach(() => {
  vi.resetAllMocks();
  m.getUserRoles.mockResolvedValue({ hasAlumniView: false });
  m.canEditProject.mockResolvedValue(false);
  m.canManageSharing.mockResolvedValue(false);
  m.isReadOnlySpace.mockResolvedValue(false);
  m.projectSpaceState.mockResolvedValue({ archived: false, earlierOnly: false, pastReader: false });
});

describe("pageCapabilities", () => {
  it("gives a personal note's owner everything without walking access", async () => {
    const note = { id: "n1", workspaceType: "Member", workspaceId: "u1", createdById: "u1" } as const;
    expect(await pageCapabilities("u1", note)).toEqual({ view: true, edit: true, organize: true, delete: true, share: true });
    expect(m.getPageAccess).not.toHaveBeenCalled();
  });

  it("walks access for someone else's personal note", async () => {
    m.getPageAccess.mockResolvedValue(viewer);
    const note = { id: "n1", workspaceType: "Member", workspaceId: "u2", createdById: "u2" } as const;
    expect(await pageCapabilities("u1", note)).toMatchObject({ view: true, edit: false });
  });

  it("asks the access walk for sources and passes the request through", async () => {
    const request = new Request("http://x");
    m.getPageAccess.mockResolvedValue(viewer);
    await pageCapabilities("u1", lab, request, { includeArchived: true });
    expect(m.getPageAccess).toHaveBeenCalledWith("u1", "p1", request, { withSources: true, includeArchived: true });
  });

  it("gives an editor edit, organize and delete, and no share unless asked", async () => {
    m.getPageAccess.mockResolvedValue(editor);
    expect(await pageCapabilities("u1", lab)).toEqual({ view: true, edit: true, organize: true, delete: true, share: false });
    expect(m.canManageSharing).not.toHaveBeenCalled();
  });

  it("adds share from manage-sharing when asked", async () => {
    m.getPageAccess.mockResolvedValue(editor);
    m.canManageSharing.mockResolvedValue(true);
    expect((await pageCapabilities("u1", lab, undefined, { withShare: true })).share).toBe(true);
    expect(m.canManageSharing).toHaveBeenCalledWith(
      { id: "p1", workspaceType: "Lab", workspaceId: null, createdById: "author" },
      "u1",
      editor,
      undefined,
    );
  });

  it("uses access already in hand instead of walking it again", async () => {
    expect(await pageCapabilities("u1", lab, undefined, { access: viewer })).toMatchObject({ view: true, edit: false });
    expect(m.getPageAccess).not.toHaveBeenCalled();
  });

  it("does not check manage-sharing for someone who cannot view", async () => {
    m.getPageAccess.mockResolvedValue({ canView: false, canEdit: false, canComment: false });
    expect(await pageCapabilities("u1", lab, undefined, { withShare: true })).toMatchObject({ view: false, share: false });
    expect(m.canManageSharing).not.toHaveBeenCalled();
  });

  it("makes an alumnus read-only in the Lab drive", async () => {
    m.getPageAccess.mockResolvedValue(editor);
    m.getUserRoles.mockResolvedValue({ hasAlumniView: true });
    expect(await pageCapabilities("alum", lab)).toMatchObject({ view: true, edit: false, organize: false, delete: false });
  });

  it("keeps an alumnus's edit when a share names them", async () => {
    m.getPageAccess.mockResolvedValue({
      ...editor,
      sources: [{ principal: { type: "user", id: "alum" }, permission: "Edit", from: "folder" }],
    });
    m.getUserRoles.mockResolvedValue({ hasAlumniView: true });
    expect((await pageCapabilities("alum", lab)).edit).toBe(true);
  });

  it("does not look up roles when the viewer could not edit anyway or the page is not in the Lab", async () => {
    m.getPageAccess.mockResolvedValue(viewer);
    await pageCapabilities("u1", lab);
    m.getPageAccess.mockResolvedValue(editor);
    await pageCapabilities("u1", project);
    expect(m.getUserRoles).not.toHaveBeenCalled();
  });

  it("lets a project editor who the page walk missed edit a project page", async () => {
    m.getPageAccess.mockResolvedValue(viewer);
    m.canEditProject.mockResolvedValue(true);
    expect(await pageCapabilities("u1", project)).toMatchObject({ edit: true, organize: true, delete: true });
    expect(m.canEditProject).toHaveBeenCalledWith("u1", "pr1", undefined);
  });

  it("leaves a project editor locked out of a page in a limited folder", async () => {
    m.getPageAccess.mockResolvedValue({ ...denied, limited: true });
    m.canEditProject.mockResolvedValue(true);
    m.canManageSharing.mockResolvedValue(true);
    expect(await pageCapabilities("u1", project, undefined, { withShare: true })).toEqual({
      view: false,
      edit: false,
      organize: false,
      delete: false,
      share: false,
    });
    expect(m.canEditProject).not.toHaveBeenCalled();
  });

  it("keeps a project editor a limited folder names as a viewer view-only", async () => {
    m.getPageAccess.mockResolvedValue({ ...viewer, limited: true });
    m.canEditProject.mockResolvedValue(true);
    expect(await pageCapabilities("u1", project)).toMatchObject({ view: true, edit: false, organize: false, delete: false });
  });

  it("does not upgrade a project editor when the access walk says nothing about a limit", async () => {
    m.getPageAccess.mockResolvedValue(denied);
    m.canEditProject.mockResolvedValue(true);
    expect((await pageCapabilities("u1", project)).edit).toBe(false);
  });

  it("asks nothing about projects for a viewer who can already edit or for a Lab page", async () => {
    m.getPageAccess.mockResolvedValue(editor);
    await pageCapabilities("u1", project);
    m.getPageAccess.mockResolvedValue(viewer);
    await pageCapabilities("u1", lab);
    expect(m.canEditProject).not.toHaveBeenCalled();
  });
});

describe("pageCapabilities in ended and earlier-term spaces", () => {
  it("is view-only in an ended space even for an editor with sharing rights", async () => {
    m.isReadOnlySpace.mockResolvedValue(true);
    m.getPageAccess.mockResolvedValue(editor);
    m.canManageSharing.mockResolvedValue(true);
    expect(await pageCapabilities("u1", project, undefined, { withShare: true })).toEqual({
      view: true,
      edit: false,
      organize: false,
      delete: false,
      share: false,
    });
  });

  it("does not hand edit back to a non-Core project editor in an ended space", async () => {
    m.isReadOnlySpace.mockResolvedValue(true);
    m.projectSpaceState.mockResolvedValue({ archived: true, earlierOnly: false, pastReader: true });
    m.getPageAccess.mockResolvedValue(viewer);
    m.canEditProject.mockResolvedValue(true);
    expect((await pageCapabilities("u1", project)).edit).toBe(false);
    expect(m.canEditProject).not.toHaveBeenCalled();
  });

  it("leaves Core with full capabilities in an ended space", async () => {
    m.isReadOnlySpace.mockResolvedValue(true);
    m.getUserRoles.mockResolvedValue({ hasAlumniView: false, isCore: true });
    m.getPageAccess.mockResolvedValue(editor);
    m.canManageSharing.mockResolvedValue(true);
    expect(await pageCapabilities("core", project, undefined, { withShare: true })).toEqual({ view: true, edit: true, organize: true, delete: true, share: true });
  });

  it("does not hand edit back to someone who was only on an earlier term", async () => {
    m.projectSpaceState.mockResolvedValue({ archived: false, earlierOnly: true, pastReader: true });
    m.getPageAccess.mockResolvedValue(viewer);
    m.canEditProject.mockResolvedValue(true);
    expect((await pageCapabilities("u1", project)).edit).toBe(false);
  });
});

describe("projectEditorUpgrade", () => {
  const open = { canEdit: false, limited: false };

  it("upgrades a current project editor outside any limited folder", async () => {
    m.canEditProject.mockResolvedValue(true);
    expect(await projectEditorUpgrade("u1", project, open)).toBe(true);
  });

  it.each([
    ["a limited folder", { canEdit: false, limited: true }, {}],
    ["an unknown limit", { canEdit: false }, {}],
    ["an ended project", open, { archived: true }],
    ["an earlier-term member", open, { earlierOnly: true }],
  ])("never upgrades for %s", async (_label, access, space) => {
    m.canEditProject.mockResolvedValue(true);
    m.projectSpaceState.mockResolvedValue({ archived: false, earlierOnly: false, pastReader: true, ...space });
    expect(await projectEditorUpgrade("u1", project, access)).toBe(false);
    expect(m.canEditProject).not.toHaveBeenCalled();
  });

  it("asks once per project when given a memo", async () => {
    m.canEditProject.mockResolvedValue(true);
    const memo = new Map<string, Promise<boolean>>();
    await projectEditorUpgrade("u1", project, open, undefined, memo);
    await projectEditorUpgrade("u1", project, open, undefined, memo);
    expect(m.canEditProject).toHaveBeenCalledTimes(1);
  });
});

describe("lockedOutByLimitedFolder", () => {
  const cases: Array<[Record<string, unknown>, boolean]> = [
    [{ ...denied, limited: true }, true],
    [{ ...viewer, limited: true }, true],
    [{ ...editor, limited: true }, false],
    [viewer, false],
    [denied, false],
  ];
  it.each(cases)("answers from the access walk (%#)", async (access, expected) => {
    m.getPageAccess.mockResolvedValue(access);
    expect(await lockedOutByLimitedFolder("u1", "p1")).toBe(expected);
    expect(m.getPageAccess).toHaveBeenCalledWith("u1", "p1", undefined, { withSources: true });
  });
});
