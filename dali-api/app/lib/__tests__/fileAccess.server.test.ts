import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/space-access.server", async () => (await import("~/lib/__tests__/space-access.mock")).openSpaceMock());
vi.mock("~/lib/db.server", () => ({ prisma: {} }));

vi.mock("~/lib/roles", () => ({
  isCore: vi.fn().mockResolvedValue(false),
  isProjectMember: vi.fn().mockResolvedValue(false),
  isLabMemberOrAlum: vi.fn().mockResolvedValue(false),
  getUserRoles: vi.fn(),
}));

vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
}));

import { isCore, isProjectMember, isLabMemberOrAlum, getUserRoles } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { canViewFile, canEditFile } from "../fileAccess.server";

const denied = { canView: false, canEdit: false, canComment: false };
const viewOnly = { canView: true, canEdit: false, canComment: true };
const full = { canView: true, canEdit: true, canComment: true };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
  vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: false } as never);
});

describe("Core workspace files", () => {
  const loose = { workspaceType: "Core", workspaceId: null, folderPageId: null };
  const inFolder = { workspaceType: "Core", workspaceId: null, folderPageId: "hiring" };

  it("a loose Core file is Core's alone: viewable and editable by Core, never by a lab member or alum", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canViewFile("core-user", loose)).toBe(true);
    expect(await canEditFile("core-user", loose)).toBe(true);
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canViewFile("labber", loose)).toBe(false);
    expect(await canEditFile("labber", loose)).toBe(false);
    vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: true } as never);
    expect(await canViewFile("alum", loose)).toBe(false);
  });

  it("a file in a Core folder follows that folder's access", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(full);
    expect(await canViewFile("core-user", inFolder)).toBe(true);
    expect(await canEditFile("core-user", inFolder)).toBe(true);
    vi.mocked(getPageAccess).mockResolvedValue(denied);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canViewFile("labber", inFolder)).toBe(false);
  });

  it("an alum named on the Core folder can view it but not edit", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ ...full, sources: [{ principal: { type: "space" }, permission: "Edit", from: "space" }] } as never);
    vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: true } as never);
    expect(await canViewFile("alum", inFolder)).toBe(true);
    expect(await canEditFile("alum", inFolder)).toBe(false);
  });
});

describe("canViewFile", () => {
  it("Member (My Drive) file: owner yes, others no", async () => {
    const file = { workspaceType: "Member", workspaceId: "u1", folderPageId: null };
    expect(await canViewFile("u1", file)).toBe(true);
    expect(await canViewFile("u2", file)).toBe(false);
  });

  it("folder file: follows the folder's view access", async () => {
    const file = { workspaceType: "Lab", workspaceId: null, folderPageId: "core-root" };
    vi.mocked(getPageAccess).mockResolvedValue(viewOnly);
    expect(await canViewFile("core-user", file)).toBe(true);
    vi.mocked(getPageAccess).mockResolvedValue(denied);
    expect(await canViewFile("lab-user", file)).toBe(false);
  });

  it("file in an unscoped lab folder the viewer can view: viewable", async () => {
    const file = { workspaceType: "Lab", workspaceId: null, folderPageId: "plain-folder" };
    vi.mocked(getPageAccess).mockResolvedValue(viewOnly);
    expect(await canViewFile("labber", file)).toBe(true);
    expect(getPageAccess).toHaveBeenCalledWith("labber", "plain-folder", undefined, { withSources: true });
  });

  it("file in a Restricted lab folder the viewer cannot view: not viewable", async () => {
    const file = { workspaceType: "Lab", workspaceId: null, folderPageId: "restricted-folder" };
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue(denied);
    expect(await canViewFile("labber", file)).toBe(false);
  });

  it("file in a project folder: viewable by a lab member via the folder", async () => {
    const file = { projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: "proj-folder" };
    vi.mocked(getPageAccess).mockResolvedValue(viewOnly);
    expect(await canViewFile("labber", file)).toBe(true);
  });

  it("loose lab-root file: viewable by a lab member, not by a non-member", async () => {
    const file = { workspaceType: "Lab", workspaceId: null, folderPageId: null };
    expect(await canViewFile("outsider", file)).toBe(false);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canViewFile("labber", file)).toBe(true);
    expect(getPageAccess).not.toHaveBeenCalled();
  });

  it("loose project file: viewable by a lab member, not by a non-member", async () => {
    const file = { projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: null };
    expect(await canViewFile("outsider", file)).toBe(false);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canViewFile("labber", file)).toBe(true);
  });

  it("forwards the request so role checks stay memoised per navigation", async () => {
    const request = new Request("http://localhost/");
    vi.mocked(getPageAccess).mockResolvedValue(viewOnly);
    await canViewFile("u", { folderPageId: "f" }, request);
    expect(getPageAccess).toHaveBeenCalledWith("u", "f", request, { withSources: true });
    await canViewFile("u", { workspaceType: "Lab", folderPageId: null }, request);
    expect(isLabMemberOrAlum).toHaveBeenCalledWith("u", request);
  });
});

describe("canEditFile", () => {
  it("Member file: owner only", async () => {
    const file = { workspaceType: "Member", workspaceId: "u1", folderPageId: null };
    expect(await canEditFile("u1", file)).toBe(true);
    expect(await canEditFile("u2", file)).toBe(false);
  });

  it("folder file: follows the folder's edit access", async () => {
    const file = { workspaceType: "Lab", workspaceId: null, folderPageId: "core-root" };
    vi.mocked(getPageAccess).mockResolvedValue(full);
    expect(await canEditFile("core-user", file)).toBe(true);
    vi.mocked(getPageAccess).mockResolvedValue(viewOnly);
    expect(await canEditFile("commenter", file)).toBe(false);
  });

  it("project file: Core or project member", async () => {
    const file = { projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: null };
    expect(await canEditFile("stranger", file)).toBe(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await canEditFile("member", file)).toBe(true);
  });

  it("lab-root file: any lab member", async () => {
    const file = { workspaceType: "Lab", workspaceId: null, folderPageId: null };
    expect(await canEditFile("outsider", file)).toBe(false);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canEditFile("labber", file)).toBe(true);
  });

  it("file in a project folder: editable by a project member or Core, not by a lab member", async () => {
    const file = { projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: "proj-folder" };
    vi.mocked(getPageAccess).mockResolvedValue(viewOnly);
    expect(await canEditFile("labber", file)).toBe(false);
    vi.mocked(getPageAccess).mockResolvedValue(full);
    expect(await canEditFile("member", file)).toBe(true);
    expect(await canEditFile("core", file)).toBe(true);
  });

  it("loose project file: editable by Core or a project member only", async () => {
    const file = { projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: null };
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canEditFile("labber", file)).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canEditFile("core", file)).toBe(true);
  });

  it("file with no folder, project or workspace: not editable", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canEditFile("labber", { folderPageId: null })).toBe(false);
  });
});

describe("alumni are read-only in the Lab drive", () => {
  const alumnus = () => vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: true } as never);

  it("can view but not edit a loose lab-root file", async () => {
    alumnus();
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const file = { workspaceType: "Lab", workspaceId: null, folderPageId: null };
    expect(await canViewFile("alum", file)).toBe(true);
    expect(await canEditFile("alum", file)).toBe(false);
  });

  it("can view but not edit a file in a lab folder that lets lab members edit", async () => {
    alumnus();
    vi.mocked(getPageAccess).mockResolvedValue({ ...full, sources: [{ principal: { type: "link", linkAccess: "LabMembers" }, permission: "Edit", from: "folder" }] });
    const file = { workspaceType: "Lab", workspaceId: null, folderPageId: "folder" };
    expect(await canViewFile("alum", file)).toBe(true);
    expect(await canEditFile("alum", file)).toBe(false);
  });

  it("can edit when a share on the folder names them", async () => {
    alumnus();
    vi.mocked(getPageAccess).mockResolvedValue({
      ...full,
      sources: [{ principal: { type: "user", id: "alum" }, permission: "Edit", from: "direct" }],
    });
    expect(await canEditFile("alum", { workspaceType: "Lab", workspaceId: null, folderPageId: "folder" })).toBe(true);
  });

  it("do not lose edit in a project folder", async () => {
    alumnus();
    vi.mocked(getPageAccess).mockResolvedValue(full);
    expect(await canEditFile("alum", { projectId: "p1", folderPageId: "folder" })).toBe(true);
  });
});
