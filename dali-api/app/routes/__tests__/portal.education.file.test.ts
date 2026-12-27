import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/education/lib/access.server", () => ({ requireEnrollment: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/s3.server", () => ({ getDownloadUrl: vi.fn(async () => "https://signed.example/f") }));

import { requireEnrollment } from "~/education/lib/access.server";
import { prisma } from "~/lib/db.server";
import { getDownloadUrl } from "~/lib/s3.server";
import { loader } from "~/routes/portal.education.$offeringId.file.$fileId";

const findUnique = (prisma as unknown as { projectFile: { findUnique: ReturnType<typeof vi.fn> } }).projectFile.findUnique;
const FILE = {
  workspaceType: "EducationOffering",
  workspaceId: "o1",
  archivedAt: null,
  currentVersion: { s3Key: "uploads/f", fileName: "syllabus.pdf", contentType: "application/octet-stream" },
};
const get = () => loader({ request: new Request("http://localhost/"), params: { offeringId: "o1", fileId: "f1" } } as never);

beforeEach(() => {
  vi.clearAllMocks();
  findUnique.mockResolvedValue(FILE);
});

describe("portal offering file", () => {
  it("opens a file stored with a generic type as what its name says it is", async () => {
    const res = (await get()) as Response;
    expect(res.headers.get("Location")).toBe("https://signed.example/f");
    expect(getDownloadUrl).toHaveBeenCalledWith("uploads/f", { contentType: "application/pdf", inline: true });
  });

  it("checks enrollment before reading the file", async () => {
    vi.mocked(requireEnrollment).mockRejectedValueOnce(new Response(null, { status: 403 }));
    await expect(get()).rejects.toMatchObject({ status: 403 });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it.each([{ workspaceId: "o2" }, { archivedAt: new Date() }, { currentVersion: null }])("404s for %o", async (extra) => {
    findUnique.mockResolvedValue({ ...FILE, ...extra });
    await expect(get()).rejects.toMatchObject({ status: 404 });
    expect(getDownloadUrl).not.toHaveBeenCalled();
  });
});
