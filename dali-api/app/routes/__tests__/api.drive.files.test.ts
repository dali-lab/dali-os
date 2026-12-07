import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: unknown, res: unknown) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, getUserRoles: vi.fn(), isCore: vi.fn(), isLabMemberOrAlum: vi.fn(), isProjectMember: vi.fn() };
});
vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
}));
vi.mock("~/lib/audit", () => ({
  logAuditEvent: vi.fn(),
}));
vi.mock("~/drive/lib/page-names.server", async (importActual) => ({
  ...(await importActual<typeof import("~/drive/lib/page-names.server")>()),
  findNameConflict: vi.fn(),
  assertUniqueName: vi.fn(),
}));
vi.mock("~/education/lib/access.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ createFileWithVersion: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getUserRoles, isCore, isLabMemberOrAlum, isProjectMember } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { assertUniqueName, PageNameConflictError } from "~/drive/lib/page-names.server";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import { action } from "~/routes/api.drive.files";

const mockPrisma = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
};

const VALID_LAB_BODY = {
  s3Key: "uploads/lab-files/logo.png",
  title: "Logo",
  fileName: "logo.png",
  contentType: "image/png",
  sizeBytes: 1024,
  scope: { kind: "Lab" },
};

const VALID_OFFERING_BODY = {
  s3Key: "uploads/drive-files/syllabus.pdf",
  title: "Syllabus",
  fileName: "syllabus.pdf",
  contentType: "application/pdf",
  sizeBytes: 4096,
  scope: { kind: "EducationOffering", offeringId: "off-1" },
};

const VALID_PROJECT_BODY = {
  s3Key: "uploads/project-files/proj-1/spec.pdf",
  title: "Spec",
  fileName: "spec.pdf",
  contentType: "application/pdf",
  sizeBytes: 2048,
  scope: { kind: "Project", projectId: "proj-1" },
};

function makeRequest(body: unknown, method = "POST") {
  return new Request("http://localhost/api/drive/files", {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: "u1", email: "u@test.com", type: "user" },
  } as any);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: false } as any);
  vi.mocked(isOfferingManager).mockResolvedValue(false);
  vi.mocked(getPageAccess).mockResolvedValue({
    canView: true,
    canEdit: true,
    canComment: true,
    canManageAccess: false,
  } as any);

  mockPrisma.project.findUnique.mockResolvedValue({ id: "proj-1" });
  vi.mocked(createFileWithVersion).mockResolvedValue({ id: "file-1", versionId: "ver-1" });
});

describe("POST /api/drive/files — Lab scope", () => {
  it("returns 201 with fileId for a lab member", async () => {
    const res = await action({ request: makeRequest(VALID_LAB_BODY) });
    expect((res as Response).status).toBe(201);
    const json = await (res as Response).json();
    expect(json).toEqual({ id: "file-1" });
    expect(createFileWithVersion).toHaveBeenCalledWith({
      actorId: "u1",
      request: expect.any(Request),
      file: { title: "Logo", workspaceType: "Lab", workspaceId: null, folderPageId: null },
      version: { s3Key: "uploads/lab-files/logo.png", fileName: "logo.png", contentType: "image/png", sizeBytes: 1024 },
    });
  });

  it("returns 403 when the caller is not a lab member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
    const res = await action({ request: makeRequest(VALID_LAB_BODY) });
    expect((res as Response).status).toBe(403);
  });

  it("returns 403 and registers nothing when the caller is an alum", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: true } as any);
    const res = await action({ request: makeRequest(VALID_LAB_BODY) });
    expect((res as Response).status).toBe(403);
    expect(createFileWithVersion).not.toHaveBeenCalled();
  });

  it("returns 400 when s3Key does not start with uploads/", async () => {
    const res = await action({
      request: makeRequest({ ...VALID_LAB_BODY, s3Key: "evil/logo.png" }),
    });
    expect((res as Response).status).toBe(400);
  });

  it("returns 403 when folderPageId is provided but viewer cannot edit the folder", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({
      canView: true,
      canEdit: false,
      canComment: false,
      canManageAccess: false,
    } as any);
    const res = await action({
      request: makeRequest({ ...VALID_LAB_BODY, folderPageId: "folder-1" }),
    });
    expect((res as Response).status).toBe(403);
  });

  it("allows upload into a folder when the viewer has edit access", async () => {
    const res = await action({
      request: makeRequest({ ...VALID_LAB_BODY, folderPageId: "folder-1" }),
    });
    expect((res as Response).status).toBe(201);
    expect(getPageAccess).toHaveBeenCalledWith("u1", "folder-1", expect.anything());
    expect(vi.mocked(createFileWithVersion).mock.calls[0][0].file.folderPageId).toBe("folder-1");
  });

  it("returns 405 for non-POST methods", async () => {
    const req = new Request("http://localhost/api/drive/files", { method: "PUT" });
    const res = await action({ request: req });
    expect((res as Response).status).toBe(405);
  });
});

describe("POST /api/drive/files — Project scope", () => {
  it("allows Core to upload to a project", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const res = await action({ request: makeRequest(VALID_PROJECT_BODY) });
    expect((res as Response).status).toBe(201);
  });

  it("allows a project member to upload", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    const res = await action({ request: makeRequest(VALID_PROJECT_BODY) });
    expect((res as Response).status).toBe(201);
    expect(isProjectMember).toHaveBeenCalledWith("u1", "proj-1");
    expect(createFileWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ file: { projectId: "proj-1", title: "Spec", folderPageId: null } }),
    );
  });

  it("returns 403 when neither Core nor a project member", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    const res = await action({ request: makeRequest(VALID_PROJECT_BODY) });
    expect((res as Response).status).toBe(403);
  });

  it("returns 404 when the project does not exist", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue(null);
    const res = await action({ request: makeRequest(VALID_PROJECT_BODY) });
    expect((res as Response).status).toBe(404);
  });
});

// The Education Drive space reads files by workspaceType/workspaceId
// (loadEducationFiles), but nothing could write one: the hub posted the
// offering id as a projectId, so uploading into a course Drive 403'd for an
// instructor and 404'd "Project not found" for Core.
describe("POST /api/drive/files — EducationOffering scope", () => {
  it("creates an offering-scoped file for a manager", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);

    const res = (await action({ request: makeRequest(VALID_OFFERING_BODY) })) as Response;

    expect(res.status).toBe(201);
    expect(await res.json()).toHaveProperty("id");
  });

  it("scopes the row to the offering, not to a project", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);

    await action({ request: makeRequest(VALID_OFFERING_BODY) });

    const file = vi.mocked(createFileWithVersion).mock.calls[0][0].file;
    expect(file).toMatchObject({ workspaceType: "EducationOffering", workspaceId: "off-1" });
    expect(file.projectId).toBeUndefined();
  });

  it("403s someone who doesn't manage the offering", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    const res = (await action({ request: makeRequest(VALID_OFFERING_BODY) })) as Response;
    expect(res.status).toBe(403);
  });

  it("403s when the target folder isn't editable", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as any);

    const res = (await action({
      request: makeRequest({ ...VALID_OFFERING_BODY, folderPageId: "f1" }),
    })) as Response;

    expect(res.status).toBe(403);
  });

  it("never looks for a project", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    await action({ request: makeRequest(VALID_OFFERING_BODY) });
    expect(mockPrisma.project.findUnique).not.toHaveBeenCalled();
  });
});

// The Lab and Member branches checked the destination folder; the project one
// didn't, so a member could aim an upload at any folder id at all.
describe("POST /api/drive/files — Project scope folder check", () => {
  it("403s when the target folder isn't editable", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as any);

    const res = (await action({
      request: makeRequest({ ...VALID_PROJECT_BODY, folderPageId: "core-folder" }),
    })) as Response;

    expect(res.status).toBe(403);
  });

  it("still allows an upload to the project root", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as any);

    const res = (await action({ request: makeRequest(VALID_PROJECT_BODY) })) as Response;

    expect(res.status).toBe(201);
  });
});

describe("POST /api/drive/files — names", () => {
  const MEMBER_BODY = { ...VALID_LAB_BODY, scope: { kind: "Member" }, folderPageId: "f1" };

  it.each([
    ["Lab", VALID_LAB_BODY, { workspaceType: "Lab", workspaceId: null, parentPageId: null }],
    ["Member", MEMBER_BODY, { workspaceType: "Member", workspaceId: "u1", parentPageId: "f1" }],
    ["EducationOffering", VALID_OFFERING_BODY, { workspaceType: "EducationOffering", workspaceId: "off-1", parentPageId: null }],
    ["Project", VALID_PROJECT_BODY, { workspaceType: "Project", workspaceId: "proj-1", parentPageId: null }],
  ])("checks the file name against the %s folder it lands in", async (_name, body, place) => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    const res = await action({ request: makeRequest(body) } as any);
    expect(res.status).toBe(201);
    expect(assertUniqueName).toHaveBeenCalledWith({ ...place, kind: "File", title: body.title });
  });

  it("409s a same-named file and registers nothing", async () => {
    vi.mocked(assertUniqueName).mockRejectedValueOnce(
      new PageNameConflictError("A file named “Logo” already exists here"),
    );
    const res = await action({ request: makeRequest(VALID_LAB_BODY) } as any);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "A file named “Logo” already exists here" });
    expect(createFileWithVersion).not.toHaveBeenCalled();
  });
});
