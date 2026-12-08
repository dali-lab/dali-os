import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isProjectMember: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  getUserRoles: vi.fn(),
}));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/lib/file-sharing.server", () => ({ sharePermissionForFile: vi.fn() }));
vi.mock("~/lib/space-access.server", () => ({ projectSpaceState: vi.fn(), offeringSpaceState: vi.fn() }));

import { isCore, isProjectMember, isLabMemberOrAlum, getUserRoles } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { sharePermissionForFile } from "~/lib/file-sharing.server";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";
import { canEditFile, canManageFileSharing, canViewFile } from "../fileAccess.server";

const project = { id: "f1", projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: null };
const offering = { id: "f2", projectId: null, workspaceType: "EducationOffering", workspaceId: "o1", folderPageId: null };
const open = { archived: false, earlierOnly: false, pastReader: false };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
  vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: false } as never);
  vi.mocked(sharePermissionForFile).mockResolvedValue(null);
  vi.mocked(projectSpaceState).mockResolvedValue(open);
  vi.mocked(offeringSpaceState).mockResolvedValue({ archived: false, pastReader: false, instructor: false });
});

describe("files in ended project spaces", () => {
  beforeEach(() => vi.mocked(projectSpaceState).mockResolvedValue({ archived: true, earlierOnly: false, pastReader: true }));

  it("lets a team member from any term view the file and never edit it", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await canViewFile("u", project)).toBe(true);
    expect(await canEditFile("u", project)).toBe(false);
  });

  it("lets a past PI who is not a lab member view the file", async () => {
    expect(await canViewFile("pi", project)).toBe(true);
  });

  it("keeps full access for Core, including a file in a folder", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canViewFile("core", project)).toBe(true);
    expect(await canEditFile("core", project)).toBe(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
    expect(await canEditFile("core", { ...project, folderPageId: "folder" })).toBe(true);
  });

  it("does not let an Edit share edit an ended space's file, or its sharing change", async () => {
    vi.mocked(sharePermissionForFile).mockResolvedValue("FullAccess");
    expect(await canEditFile("u", project)).toBe(false);
    expect(await canManageFileSharing("u", project)).toBe(false);
  });

  it("keeps a file in a folder read-only for someone the folder lets edit", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
    expect(await canEditFile("u", { ...project, folderPageId: "folder" })).toBe(false);
  });

  it("keeps lab members' view and denies a stranger", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue({ archived: true, earlierOnly: false, pastReader: false });
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canViewFile("lab", project)).toBe(true);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
    expect(await canViewFile("stranger", project)).toBe(false);
  });
});

describe("files on an active project", () => {
  it("lets the current team edit", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await canEditFile("u", project)).toBe(true);
  });

  it("gives an earlier-term member view only", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue({ archived: false, earlierOnly: true, pastReader: true });
    vi.mocked(isProjectMember).mockResolvedValue(true);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await canViewFile("u", project)).toBe(true);
    expect(await canEditFile("u", project)).toBe(false);
  });

  it("lets Core edit", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canEditFile("core", project)).toBe(true);
  });
});

describe("files in ended courses", () => {
  it("lets an approved applicant view the file, not edit it", async () => {
    vi.mocked(offeringSpaceState).mockResolvedValue({ archived: true, pastReader: true, instructor: false });
    expect(await canViewFile("student", offering)).toBe(true);
    expect(await canEditFile("student", offering)).toBe(false);
  });

  it("denies someone who was never in the course", async () => {
    vi.mocked(offeringSpaceState).mockResolvedValue({ archived: true, pastReader: false, instructor: false });
    expect(await canViewFile("stranger", offering)).toBe(false);
  });
});
