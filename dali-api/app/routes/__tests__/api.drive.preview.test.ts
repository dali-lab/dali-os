import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireLabMemberSession: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/fileAccess.server", () => ({ canViewFile: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: vi.fn(), getDownloadUrl: vi.fn() }));

import { requireLabMemberSession } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { canViewFile } from "~/lib/fileAccess.server";
import { getDownloadUrl, isS3Configured } from "~/lib/s3.server";
import { loader } from "~/routes/api.drive.preview";

const findUnique = (prisma as unknown as { projectFile: { findUnique: ReturnType<typeof vi.fn> } }).projectFile.findUnique;

const file = (contentType: string | null, extra: Record<string, unknown> = {}) => ({
  id: "f1",
  archivedAt: null,
  projectId: null,
  workspaceType: "Lab",
  workspaceId: null,
  folderPageId: null,
  currentVersion: { s3Key: "uploads/f1", fileName: "upload.bin", contentType },
  ...extra,
});

const get = (query = "?fileId=f1") =>
  loader({ request: new Request(`http://localhost/api/drive/preview${query}`) } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(isS3Configured).mockReturnValue(true);
  vi.mocked(canViewFile).mockResolvedValue(true);
  vi.mocked(getDownloadUrl).mockResolvedValue("https://signed.example/f1");
  findUnique.mockResolvedValue(file("image/png"));
});

describe("GET /api/drive/preview", () => {
  it("returns a short-lived inline link typed from the stored content type", async () => {
    const res = await get();
    expect(await res.json()).toEqual({ url: "https://signed.example/f1", kind: "image", contentType: "image/png" });
    expect(getDownloadUrl).toHaveBeenCalledWith("uploads/f1", { inline: true, contentType: "image/png", expiresIn: 300 });
  });

  it("previews a PDF whose title has no extension", async () => {
    findUnique.mockResolvedValue(file("application/pdf"));
    expect(((await (await get()).json()) as { kind: string }).kind).toBe("pdf");
  });

  it.each([
    ["scan.pdf", "application/octet-stream", "pdf", "application/pdf", "application/pdf"],
    ["data.csv", "text/csv", "text", "text/csv", "text/plain; charset=utf-8"],
    ["clip.mp4", "video/mp4", "video", "video/mp4", "video/mp4"],
  ])("previews %s stored as %s", async (fileName, stored, kind, contentType, servedAs) => {
    findUnique.mockResolvedValue(file(stored, { currentVersion: { s3Key: "uploads/f1", fileName, contentType: stored } }));
    expect(await (await get()).json()).toEqual({ url: "https://signed.example/f1", kind, contentType });
    expect(getDownloadUrl).toHaveBeenCalledWith("uploads/f1", { inline: true, contentType: servedAs, expiresIn: 300 });
  });

  it("denies a viewer who cannot see the file, without signing anything", async () => {
    vi.mocked(canViewFile).mockResolvedValue(false);
    const res = await get();
    expect(res.status).toBe(404);
    expect(getDownloadUrl).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing, archived or unversioned file", async () => {
    findUnique.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
    findUnique.mockResolvedValue(file("image/png", { archivedAt: new Date() }));
    expect((await get()).status).toBe(404);
    findUnique.mockResolvedValue(file("image/png", { currentVersion: null }));
    expect((await get()).status).toBe(404);
    expect((await get("")).status).toBe(404);
  });

  it("refuses types it cannot show inline", async () => {
    findUnique.mockResolvedValue(file("application/zip"));
    const res = await get();
    expect(res.status).toBe(415);
    expect(getDownloadUrl).not.toHaveBeenCalled();
  });

  it("falls back to the raw route when storage is not configured", async () => {
    vi.mocked(isS3Configured).mockReturnValue(false);
    expect(((await (await get()).json()) as { url: string }).url).toBe("/api/upload/raw?key=uploads%2Ff1");
  });

  it("passes the auth failure through", async () => {
    const denied = new Response("no", { status: 401 });
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: denied } as never);
    expect(await get()).toBe(denied);
  });
});
