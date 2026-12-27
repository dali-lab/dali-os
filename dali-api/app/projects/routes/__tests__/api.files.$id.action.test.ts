import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  requireLabMemberSession: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
  redirectPartnerToPortal: vi.fn(),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/fileAccess.server", () => ({ canViewFile: vi.fn(), canEditFile: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({
  getDownloadUrl: vi.fn(async (key: string, o?: { fileName?: string }) => `url:${key}:${o?.fileName ?? ""}`),
}));
vi.mock("~/lib/collabAuth.server", () => ({ hydrateAuthors: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ addFileVersion: vi.fn() }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  trashItem: vi.fn(),
  renameItem: vi.fn(),
  failureResponse: (f: { error: string; status: number }) => Response.json({ error: f.error }, { status: f.status }),
}));
vi.mock("../../lib/file-notifications.server", () => ({ notifyFileNewVersion: vi.fn() }));

import { requireAuth, requireLabMemberSession, isLabMemberSession, redirectPartnerToPortal } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { canViewFile, canEditFile } from "~/lib/fileAccess.server";
import { hydrateAuthors } from "~/lib/collabAuth.server";
import { addFileVersion } from "~/drive/lib/file-lifecycle.server";
import { trashItem, renameItem } from "~/drive/lib/drive-items.server";
import { notifyFileNewVersion } from "../../lib/file-notifications.server";
import { loader, action } from "~/projects/routes/api.files.$id";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const FILE = {
  id: "f1",
  archivedAt: null,
  projectId: "p1",
  workspaceType: "Project",
  workspaceId: "p1",
  folderPageId: null,
};

function call(method: string, body?: unknown, raw?: string) {
  const request = new Request("http://localhost/api/files/f1", {
    method,
    headers: { "content-type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  return action({ request, params: { id: "f1" } } as any) as Promise<Response>;
}

const VERSION = { intent: "version", s3Key: "uploads/project-files/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1_v2.pdf", fileName: "v2.pdf", contentType: "application/pdf", sizeBytes: 12 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as any);
  vi.mocked(canEditFile).mockResolvedValue(true);
  vi.mocked(notifyFileNewVersion).mockResolvedValue(undefined as never);
  db.projectFile.findUnique.mockResolvedValue(FILE);
  db.projectFile.update.mockResolvedValue({});
  vi.mocked(addFileVersion).mockResolvedValue({ versionId: "v2" });
  vi.mocked(trashItem).mockResolvedValue({ ok: true, alreadyInTrash: false, archivedDescendants: 0, archivedFiles: 1 });
  vi.mocked(renameItem).mockResolvedValue({ ok: true, title: "X" });
});

describe("files action — access", () => {
  it("rejects methods other than POST and DELETE", async () => {
    expect((await call("PUT", {})).status).toBe(405);
    expect(db.projectFile.findUnique).not.toHaveBeenCalled();
  });

  it("404s a missing or archived file", async () => {
    db.projectFile.findUnique.mockResolvedValue(null);
    expect((await call("DELETE")).status).toBe(404);
    db.projectFile.findUnique.mockResolvedValue({ ...FILE, archivedAt: new Date() });
    expect((await call("DELETE")).status).toBe(404);
    expect(trashItem).not.toHaveBeenCalled();
  });

  it("returns the member-session failure for non-members", async () => {
    const denied = new Response("no", { status: 401 });
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: denied } as any);
    expect(await call("DELETE")).toBe(denied);
    expect(trashItem).not.toHaveBeenCalled();
  });

  it("checks the session before looking the file up, so signed-out callers can't probe which ids exist", async () => {
    const denied = new Response("no", { status: 401 });
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: denied } as any);
    db.projectFile.findUnique.mockResolvedValue(null);
    expect(await call("DELETE")).toBe(denied);
    expect(db.projectFile.findUnique).not.toHaveBeenCalled();
  });

  it("403s a member who cannot edit the file and checks edit rights against the file's workspace", async () => {
    vi.mocked(canEditFile).mockResolvedValue(false);
    expect((await call("POST", { intent: "rename", title: "X" })).status).toBe(403);
    expect(canEditFile).toHaveBeenCalledWith("u1", expect.objectContaining({ projectId: "p1", workspaceType: "Project" }), expect.any(Request));
    expect(db.projectFile.update).not.toHaveBeenCalled();
  });
});

describe("files action — DELETE", () => {
  it("trashes the file as the caller", async () => {
    const res = await call("DELETE");
    expect(res.status).toBe(200);
    expect(trashItem).toHaveBeenCalledWith({ item: { type: "file", id: "f1" }, userId: "u1", request: expect.any(Request) });
  });

  it("passes on the service's refusal", async () => {
    vi.mocked(trashItem).mockResolvedValue({ ok: false, status: 403, error: "You can't edit this file" });
    expect((await call("DELETE")).status).toBe(403);
  });
});

describe("files action — POST validation", () => {
  it("rejects malformed JSON, unknown intents, blank titles and bad version fields", async () => {
    expect((await call("POST", undefined, "{bad")).status).toBe(400);
    expect((await call("POST", { intent: "other" })).status).toBe(400);
    expect((await call("POST", { intent: "rename", title: "   " })).status).toBe(400);
    expect((await call("POST", { intent: "rename", title: "x".repeat(201) })).status).toBe(400);
    expect((await call("POST", { ...VERSION, sizeBytes: -1 })).status).toBe(400);
    expect((await call("POST", { ...VERSION, sizeBytes: 1.5 })).status).toBe(400);
    expect(db.projectFile.update).not.toHaveBeenCalled();
    expect(addFileVersion).not.toHaveBeenCalled();
  });

  it.each([
    "private/other-file",
    "uploads/abc",
    "uploads/project-files/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u2_v2.pdf",
    "uploads/project-files/p2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1_v2.pdf",
    "uploads/avatars/u2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.webp",
    "uploads/resumes/u2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.pdf",
    "uploads/doc-images/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1_figure.png",
  ])("refuses a version at %s, which wasn't issued to the caller for this file", async (s3Key) => {
    const res = await call("POST", { ...VERSION, s3Key });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid file key" });
    expect(addFileVersion).not.toHaveBeenCalled();
  });
});

describe("files action — rename", () => {
  it("renames through the item service with the trimmed title and reports the stored one", async () => {
    vi.mocked(renameItem).mockResolvedValue({ ok: true, title: "New name (2)" });
    const res = await call("POST", { intent: "rename", title: "  New name " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, title: "New name (2)" });
    expect(renameItem).toHaveBeenCalledWith({
      item: { type: "file", id: "f1" },
      userId: "u1",
      request: expect.any(Request),
      title: "New name",
    });
  });
});

describe("files action — new version", () => {
  it("appends a version by the caller and notifies prior commenters", async () => {
    const res = await call("POST", VERSION);
    expect(await res.json()).toEqual({ ok: true, versionId: "v2" });
    expect(addFileVersion).toHaveBeenCalledWith({
      fileId: "f1",
      actorId: "u1",
      request: expect.any(Request),
      version: { s3Key: "uploads/project-files/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1_v2.pdf", fileName: "v2.pdf", contentType: "application/pdf", sizeBytes: 12 },
    });
    expect(notifyFileNewVersion).toHaveBeenCalledWith({ fileId: "f1", uploadedById: "u1" });
  });

  it("still succeeds when the notification fails", async () => {
    vi.mocked(notifyFileNewVersion).mockRejectedValue(new Error("mail down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call("POST", VERSION)).status).toBe(200);
    spy.mockRestore();
  });
});

describe("files loader — versions", () => {
  it("lists versions newest first with uploader names, current flag and a title-named download URL", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
    vi.mocked(isLabMemberSession).mockResolvedValue(true);
    vi.mocked(redirectPartnerToPortal).mockResolvedValue(null);
    vi.mocked(canViewFile).mockResolvedValue(true);
    vi.mocked(hydrateAuthors).mockResolvedValue([{ id: "u1", name: "Ada Lovelace" }] as any);
    db.projectFile.findUnique.mockResolvedValue({
      ...FILE,
      title: "Brief",
      currentVersionId: "v2",
      versions: [
        { id: "v2", fileName: "b2.pdf", contentType: "application/pdf", sizeBytes: 2, uploadedById: "u1", createdAt: new Date("2026-02-01T00:00:00Z"), s3Key: "uploads/b2" },
        { id: "v1", fileName: "b1.pdf", contentType: "application/pdf", sizeBytes: 1, uploadedById: "gone", createdAt: new Date("2026-01-01T00:00:00Z"), s3Key: "uploads/b1" },
      ],
    });
    const res = (await loader({ request: new Request("http://localhost/api/files/f1"), params: { id: "f1" } } as any)) as Response;
    const body = await res.json();
    expect(body.versions.map((v: any) => [v.id, v.isCurrent, v.uploadedBy])).toEqual([
      ["v2", true, "Ada Lovelace"],
      ["v1", false, expect.any(String)],
    ]);
    expect(body.versions[0].downloadUrl).toBe("url:uploads/b2:Brief.pdf");
    expect(body.versions[1].uploadedBy).not.toBe("Ada Lovelace");
  });

  it("404s an archived file", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
    vi.mocked(isLabMemberSession).mockResolvedValue(true);
    vi.mocked(redirectPartnerToPortal).mockResolvedValue(null);
    db.projectFile.findUnique.mockResolvedValue({ ...FILE, archivedAt: new Date(), versions: [] });
    const res = (await loader({ request: new Request("http://localhost/api/files/f1"), params: { id: "f1" } } as any)) as Response;
    expect(res.status).toBe(404);
    expect(canViewFile).not.toHaveBeenCalled();
  });
});
