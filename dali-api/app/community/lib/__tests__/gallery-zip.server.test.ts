import { beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";

const events: string[] = [];
const s3 = vi.hoisted(() => ({
  headObject: vi.fn(async (_key: string): Promise<{ sizeBytes: number; contentType: string | null } | null> => ({
    sizeBytes: 1000,
    contentType: "image/jpeg",
  })),
  getObjectStream: vi.fn(),
  attachmentDisposition: vi.fn((name: string) => `attachment; filename="${name}"`),
}));
const albums = vi.hoisted(() => ({ albumZipPosts: vi.fn() }));

vi.mock("~/lib/s3.server", () => s3);
vi.mock("../gallery-albums.server", () => albums);

import { albumZipResponse } from "../gallery-zip.server";

const viewer = { id: "me", core: false, name: "Maya" };
const posts = [
  { id: "p1", caption: "Demo day", imageKey: "uploads/o/1.jpg", displayKey: "uploads/d/1.webp" },
  { id: "p2", caption: "Demo day", imageKey: "uploads/o/2.jpg", displayKey: null },
  { id: "p3", caption: null, imageKey: "uploads/o/3.png", displayKey: "uploads/d/3.webp" },
];

function stream(key: string) {
  return (async function* () {
    events.push(`open ${key}`);
    yield new TextEncoder().encode(`${key}-a`);
    await new Promise((r) => setTimeout(r, 5));
    yield new TextEncoder().encode(`${key}-b`);
    events.push(`end ${key}`);
  })();
}

beforeEach(() => {
  vi.clearAllMocks();
  events.length = 0;
  albums.albumZipPosts.mockResolvedValue({ album: { id: "al1", title: "Technigala 26F" }, posts });
  s3.getObjectStream.mockImplementation(async (key: string) => stream(key));
});

async function unzip(res: Response) {
  return JSZip.loadAsync(await res.arrayBuffer());
}

describe("albumZipResponse", () => {
  it("is null for a missing or empty album", async () => {
    albums.albumZipPosts.mockResolvedValueOnce(null);
    expect(await albumZipResponse(viewer, "gone")).toBeNull();
    albums.albumZipPosts.mockResolvedValueOnce({ album: { id: "al1", title: "T" }, posts: [] });
    expect(await albumZipResponse(viewer, "al1")).toBeNull();
  });

  it("asks only for what the viewer can see", async () => {
    await albumZipResponse(viewer, "al1");
    expect(albums.albumZipPosts).toHaveBeenCalledWith(viewer, "al1");
  });

  it("zips the originals under de-duplicated names, in page order", async () => {
    const res = (await albumZipResponse(viewer, "al1"))!;
    expect(res.headers.get("Content-Type")).toBe("application/zip");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="Technigala 26F.zip"');
    const zip = await unzip(res);
    expect(Object.keys(zip.files)).toEqual(["gallery-demo-day.jpg", "gallery-demo-day (2).jpg", "gallery-photo.png"]);
    expect(await zip.file("gallery-demo-day.jpg")!.async("string")).toBe("uploads/o/1.jpg-auploads/o/1.jpg-b");
  });

  it("opens an entry's S3 object only after the previous one has drained", async () => {
    await unzip((await albumZipResponse(viewer, "al1"))!);
    expect(events).toEqual([
      "open uploads/o/1.jpg",
      "end uploads/o/1.jpg",
      "open uploads/o/2.jpg",
      "end uploads/o/2.jpg",
      "open uploads/o/3.png",
      "end uploads/o/3.png",
    ]);
  });

  it("opens nothing until the response is read", async () => {
    await albumZipResponse(viewer, "al1");
    expect(s3.getObjectStream).not.toHaveBeenCalled();
  });

  it("streams with STORE and never builds the archive in memory", async () => {
    const generateNodeStream = vi.spyOn(JSZip.prototype, "generateNodeStream");
    const generateAsync = vi.spyOn(JSZip.prototype, "generateAsync");
    await unzip((await albumZipResponse(viewer, "al1"))!);
    expect(generateNodeStream).toHaveBeenCalledWith(expect.objectContaining({ streamFiles: true, compression: "STORE" }));
    expect(generateAsync).not.toHaveBeenCalled();
    generateNodeStream.mockRestore();
    generateAsync.mockRestore();
  });

  it("switches to display copies and says so in the name past 3.5 GB of originals", async () => {
    s3.headObject.mockResolvedValue({ sizeBytes: 1.3 * 1024 ** 3, contentType: "image/jpeg" });
    const res = (await albumZipResponse(viewer, "al1"))!;
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="Technigala 26F (smaller copies).zip"');
    await unzip(res);
    expect(s3.getObjectStream.mock.calls.map((c) => c[0])).toEqual(["uploads/d/1.webp", "uploads/o/2.jpg", "uploads/d/3.webp"]);
  });

  it("stays on originals just under the line", async () => {
    s3.headObject.mockResolvedValue({ sizeBytes: (3.5 * 1024 ** 3) / 3, contentType: null });
    const res = (await albumZipResponse(viewer, "al1"))!;
    expect(res.headers.get("Content-Disposition")).not.toContain("smaller");
    await res.body!.cancel();
  });
});
