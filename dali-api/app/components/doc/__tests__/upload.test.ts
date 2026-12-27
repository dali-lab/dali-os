import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scaledGalleryCopy } from "~/community/lib/gallery";
import { MAX_UPLOAD_BYTES } from "~/lib/file-validation";
import { uploadFileToS3AtKey } from "~/lib/upload-client";
import { editorImageKey, editorThumbSrc, imageThumb, uploadEditorImage, withUploadErrorToast } from "../upload";

vi.mock("~/lib/upload-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/upload-client")>()),
  newUploadKey: (prefix: string, name: string) => `${prefix}/u1-${name}`,
  uploadFileToS3AtKey: vi.fn(),
}));
vi.mock("~/community/lib/gallery", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/community/lib/gallery")>()),
  scaledGalleryCopy: vi.fn(),
}));

const file = new File(["x"], "photo.png", { type: "image/png" });

function fileOfSize(size: number, name: string, type: string) {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

describe("uploadEditorImage", () => {
  const OVER_CAP = MAX_UPLOAD_BYTES + 1;
  const close = vi.fn();
  const decode = vi.fn();
  const notify = vi.fn();
  const display = fileOfSize(2 * 1024 * 1024, "display.webp", "image/webp");
  const thumb = fileOfSize(80 * 1024, "thumb.webp", "image/webp");

  function uploads() {
    return vi.mocked(uploadFileToS3AtKey).mock.calls.map(([f, key]) => ({ file: f, key }));
  }
  function uploaded() {
    return uploads()[0].file;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    decode.mockResolvedValue({ width: 4096, height: 2048, close });
    vi.stubGlobal("createImageBitmap", decode);
    vi.mocked(uploadFileToS3AtKey).mockImplementation(async (f, key) => ({
      s3Key: `uploads/${key}`,
      fileName: f.name,
      contentType: f.type,
      sizeBytes: f.size,
    }));
    vi.mocked(scaledGalleryCopy).mockImplementation(async (_b, _w, _h, kind) =>
      kind === "thumb" ? thumb : display,
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it("stores a small image as it came, with no small copy and no notice", async () => {
    decode.mockResolvedValue({ width: 600, height: 400, close });
    const small = fileOfSize(200 * 1024, "photo b.png", "image/png");

    await expect(uploadEditorImage(small, notify)).resolves.toBe(
      "/api/upload/raw?key=uploads%2Fdoc-images%2Fu1-photo%20b.png",
    );

    expect(uploads()).toEqual([{ file: small, key: "doc-images/u1-photo b.png" }]);
    expect(scaledGalleryCopy).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("stores a long image under the cap at display size, quietly", async () => {
    const photo = fileOfSize(6 * 1024 * 1024, "IMG_0695.jpeg", "image/jpeg");

    await uploadEditorImage(photo, notify);

    expect(scaledGalleryCopy).toHaveBeenCalledWith(expect.anything(), 2048, 1024, "display");
    expect(uploaded().name).toBe("IMG_0695.webp");
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps the original when the display copy would be bigger", async () => {
    const tiny = fileOfSize(1024 * 1024, "flat.png", "image/png");

    await uploadEditorImage(tiny, notify);

    expect(uploaded()).toBe(tiny);
  });

  it("saves a 640px copy next to a wide image, named after the key the server issued", async () => {
    decode.mockResolvedValue({ width: 1600, height: 900, close });
    const photo = fileOfSize(900 * 1024, "head.jpeg", "image/jpeg");
    vi.mocked(uploadFileToS3AtKey).mockImplementation(async (f, key) => ({
      s3Key: key.includes("/thumbs/") ? key : "uploads/doc-images/server-u_me_head.jpeg",
      fileName: f.name,
      contentType: f.type,
      sizeBytes: f.size,
    }));

    const src = await uploadEditorImage(photo, notify);

    expect(scaledGalleryCopy).toHaveBeenCalledWith(expect.anything(), 640, 360, "thumb");
    expect(uploads()).toEqual([
      { file: photo, key: "doc-images/u1-head.jpeg" },
      { file: thumb, key: "uploads/doc-images/thumbs/server-u_me_head.jpeg" },
    ]);
    expect(editorThumbSrc(src)).toBe(
      "/api/upload/raw?key=uploads%2Fdoc-images%2Fthumbs%2Fserver-u_me_head.jpeg",
    );
  });

  it("still returns the image when the small copy fails to upload", async () => {
    vi.mocked(uploadFileToS3AtKey).mockImplementation(async (f, key) => {
      if (key.includes("/thumbs/")) throw new Error("Upload to storage failed");
      return { s3Key: `uploads/${key}`, fileName: f.name, contentType: f.type, sizeBytes: f.size };
    });

    await expect(uploadEditorImage(fileOfSize(1024, "a.png", "image/png"))).resolves.toBe(
      "/api/upload/raw?key=uploads%2Fdoc-images%2Fu1-a.png",
    );
  });

  it("skips the small copy when encoding it fails", async () => {
    vi.mocked(scaledGalleryCopy).mockImplementation(async (_b, _w, _h, kind) =>
      kind === "thumb" ? null : display,
    );

    await uploadEditorImage(fileOfSize(OVER_CAP, "a.png", "image/png"));

    expect(uploads()).toHaveLength(1);
  });

  it("uploads a smaller copy of an over-cap image and says what happened", async () => {
    await uploadEditorImage(fileOfSize(24 * 1024 * 1024, "paste.final.png", "image/png"), notify);

    expect(scaledGalleryCopy).toHaveBeenCalledWith(expect.anything(), 2048, 1024, "display");
    expect(uploaded().name).toBe("paste.final.webp");
    expect(uploaded().type).toBe("image/webp");
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      "Image shrunk from 24 MB to 2.0 MB to fit the 10 MB limit.",
    );
    expect(close).toHaveBeenCalledOnce();
  });

  it("re-encodes at full size when the image is heavy but not long", async () => {
    decode.mockResolvedValue({ width: 1600, height: 900, close });

    await uploadEditorImage(fileOfSize(OVER_CAP, "scan.png", "image/png"), notify);

    expect(scaledGalleryCopy).toHaveBeenCalledWith(expect.anything(), 1600, 900, "display");
  });

  it("works without a notify callback", async () => {
    await uploadEditorImage(fileOfSize(OVER_CAP, "photo.png", "image/png"));

    expect(uploaded().type).toBe("image/webp");
  });

  it.each([
    ["an animated GIF", "loop.gif", "image/gif"],
    ["an SVG", "logo.svg", "image/svg+xml"],
    ["a video", "clip.mp4", "video/mp4"],
    ["an attachment", "data.zip", "application/zip"],
  ])("leaves %s alone so the upload reports the cap", async (_label, name, type) => {
    const big = fileOfSize(OVER_CAP, name, type);

    await uploadEditorImage(big, notify);

    expect(uploads()).toEqual([{ file: big, key: `doc-images/u1-${name}` }]);
    expect(decode).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps the original when the browser can't decode it", async () => {
    decode.mockRejectedValue(new DOMException("bad image", "InvalidStateError"));
    const heic = fileOfSize(OVER_CAP, "photo.heic", "image/heic");

    await uploadEditorImage(heic, notify);

    expect(uploads()).toEqual([{ file: heic, key: "doc-images/u1-photo.heic" }]);
    expect(notify).not.toHaveBeenCalled();
  });

  it.each([
    ["encoding fails", null],
    ["the copy is still over the cap", fileOfSize(OVER_CAP, "display.webp", "image/webp")],
  ])("keeps the original when %s", async (_label, copy) => {
    vi.mocked(scaledGalleryCopy).mockImplementation(async (_b, _w, _h, kind) =>
      kind === "thumb" ? thumb : copy,
    );
    const big = fileOfSize(OVER_CAP, "photo.png", "image/png");

    await uploadEditorImage(big, notify);

    expect(uploaded()).toBe(big);
    expect(notify).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("editorThumbSrc", () => {
  it.each([
    ["/api/upload/raw?key=uploads%2Fdoc-images%2Fa-b.png", "/api/upload/raw?key=uploads%2Fdoc-images%2Fthumbs%2Fa-b.png"],
    ["/api/upload/raw?key=uploads/doc-images/a-b.png", "/api/upload/raw?key=uploads%2Fdoc-images%2Fthumbs%2Fa-b.png"],
  ])("points %s at its small copy", (src, thumbSrc) => {
    expect(editorThumbSrc(src)).toBe(thumbSrc);
  });

  it.each([
    "https://example.com/a.png",
    "/blog-default-cover.svg",
    "/api/upload/raw?key=uploads%2Fbanners%2Fa.png",
    "/api/upload/raw?key=uploads%2Fdoc-images%2Fthumbs%2Fa.png",
    "/api/upload/raw?nokey=1",
  ])("has no small copy for %s", (src) => {
    expect(editorThumbSrc(src)).toBeNull();
  });
});

describe("editorImageKey", () => {
  it("reads the key out of an editor image src", () => {
    expect(editorImageKey("/api/upload/raw?key=uploads%2Fdoc-images%2Fa.png")).toBe("uploads/doc-images/a.png");
  });

  it("is null for any other src", () => {
    expect(editorImageKey("https://example.com/a.png")).toBeNull();
    expect(editorImageKey("/api/upload/raw?nokey=1")).toBeNull();
  });
});

describe("imageThumb", () => {
  const close = vi.fn();
  const decode = vi.fn();
  const copy = new File(["t"], "thumb.webp", { type: "image/webp" });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("createImageBitmap", decode);
    vi.mocked(scaledGalleryCopy).mockResolvedValue(copy);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("scales a wide image down to the card width", async () => {
    decode.mockResolvedValue({ width: 4000, height: 2000, close });
    expect(await imageThumb(file)).toBe(copy);
    expect(scaledGalleryCopy).toHaveBeenCalledWith(expect.anything(), 640, 320, "thumb");
    expect(close).toHaveBeenCalledOnce();
  });

  it("re-encodes a narrow image at its own size", async () => {
    decode.mockResolvedValue({ width: 300, height: 200, close });
    await imageThumb(file);
    expect(scaledGalleryCopy).toHaveBeenCalledWith(expect.anything(), 300, 200, "thumb");
  });

  it("makes no copy of a GIF or an image the browser can't decode", async () => {
    expect(await imageThumb(new File(["g"], "a.gif", { type: "image/gif" }))).toBeNull();
    decode.mockRejectedValue(new Error("bad"));
    expect(await imageThumb(file)).toBeNull();
    expect(scaledGalleryCopy).not.toHaveBeenCalled();
  });
});

describe("withUploadErrorToast", () => {
  it("returns the uploaded src without showing an error", async () => {
    const showError = vi.fn();
    const upload = withUploadErrorToast(async () => "/api/upload/raw?key=a", showError);

    await expect(upload(file)).resolves.toBe("/api/upload/raw?key=a");
    expect(showError).not.toHaveBeenCalled();
  });

  it("shows the upload error message and rethrows it", async () => {
    const showError = vi.fn();
    const err = new Error("File too large (max 10 MB)");
    const upload = withUploadErrorToast(async () => {
      throw err;
    }, showError);

    await expect(upload(file)).rejects.toBe(err);
    expect(showError).toHaveBeenCalledExactlyOnceWith("File too large (max 10 MB)");
  });

  it("falls back to a generic message for non-Error or empty rejections", async () => {
    const showError = vi.fn();
    const upload = withUploadErrorToast(() => Promise.reject("boom"), showError);
    await expect(upload(file)).rejects.toBe("boom");

    const empty = withUploadErrorToast(() => Promise.reject(new Error("")), showError);
    await expect(empty(file)).rejects.toThrow();

    expect(showError.mock.calls).toEqual([["Upload failed"], ["Upload failed"]]);
  });
});
