import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/pdf/render.server", () => ({ renderHtmlToPng: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ isS3Configured: vi.fn(), getObjectWithMetadata: vi.fn(), putObject: vi.fn() }));

import { renderHtmlToPng } from "~/lib/pdf/render.server";
import { getPreviewImage, previewImageResponse, readPreviewImage, type PreviewImage } from "~/lib/preview-image/preview-image.server";
import { getObjectWithMetadata, isS3Configured, putObject } from "~/lib/s3.server";

const PNG = Buffer.from("fresh");
const STORED = Buffer.from("stored");
let n = 0;
const image = (over: Partial<PreviewImage> = {}): PreviewImage => ({
  kind: "document",
  id: `d${++n}`,
  version: "v1",
  size: { w: 1200, h: 630 },
  markup: () => "<p>hi</p>",
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(isS3Configured).mockReturnValue(true);
  vi.mocked(getObjectWithMetadata).mockResolvedValue(null);
  vi.mocked(putObject).mockResolvedValue(undefined as never);
  vi.mocked(renderHtmlToPng).mockResolvedValue(`image/png;base64,${PNG.toString("base64")}`);
});

describe("getPreviewImage", () => {
  it("serves the stored picture without rendering when its version matches", async () => {
    vi.mocked(getObjectWithMetadata).mockResolvedValue({ body: STORED, metadata: { v: "v1" } });
    const markup = vi.fn(() => "<p>hi</p>");
    expect(await getPreviewImage(image({ markup }))).toEqual(STORED);
    expect(markup).not.toHaveBeenCalled();
    expect(renderHtmlToPng).not.toHaveBeenCalled();
  });

  it("renders and overwrites the same key when the stored version is old", async () => {
    vi.mocked(getObjectWithMetadata).mockResolvedValue({ body: STORED, metadata: { v: "v0" } });
    expect(await getPreviewImage(image({ id: "same" }))).toEqual(PNG);
    expect(renderHtmlToPng).toHaveBeenCalledWith("<p>hi</p>", { w: 1200, h: 630 }, { waitUntil: "load" });
    expect(putObject).toHaveBeenCalledWith("link-previews/document/same.png", PNG, "image/png", { v: "v1" });
  });

  it("renders once for requests that arrive together, then answers from memory", async () => {
    const i = image();
    expect(await Promise.all([getPreviewImage(i), getPreviewImage(i)])).toEqual([PNG, PNG]);
    await getPreviewImage(i);
    expect(renderHtmlToPng).toHaveBeenCalledTimes(1);
    expect(getObjectWithMetadata).toHaveBeenCalledTimes(1);
  });

  it("renders without touching storage when S3 is not configured", async () => {
    vi.mocked(isS3Configured).mockReturnValue(false);
    expect(await getPreviewImage(image())).toEqual(PNG);
    expect(getObjectWithMetadata).not.toHaveBeenCalled();
    expect(putObject).not.toHaveBeenCalled();
  });

  it("still answers when storage can't be read or written", async () => {
    vi.mocked(getObjectWithMetadata).mockRejectedValue(new Error("down"));
    vi.mocked(putObject).mockRejectedValue(new Error("down"));
    expect(await getPreviewImage(image())).toEqual(PNG);
  });

  it("stores and remembers nothing when a render fails, so the next request tries again", async () => {
    const i = image();
    vi.mocked(renderHtmlToPng).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("no browser"));
    expect(await getPreviewImage(i)).toBeNull();
    expect(await getPreviewImage(i)).toBeNull();
    expect(putObject).not.toHaveBeenCalled();
    expect(await getPreviewImage(i)).toEqual(PNG);
  });

  it("keeps kinds with the same id apart", async () => {
    await getPreviewImage(image({ kind: "booking", id: "x" }));
    await getPreviewImage(image({ kind: "booking-strip", id: "x" }));
    expect(vi.mocked(putObject).mock.calls.map(([key]) => key)).toEqual([
      "link-previews/booking/x.png",
      "link-previews/booking-strip/x.png",
    ]);
  });
});

describe("previewImageResponse", () => {
  it("serves a cacheable PNG, or 503 without one", async () => {
    const ok = previewImageResponse(PNG, 300);
    expect(ok.headers.get("Content-Type")).toBe("image/png");
    expect(ok.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(Buffer.from(await ok.arrayBuffer())).toEqual(PNG);
    const missing = previewImageResponse(null, 300);
    expect(missing.status).toBe(503);
    expect(missing.headers.get("Cache-Control")).toBeNull();
  });
});

describe("readPreviewImage", () => {
  beforeEach(() => vi.resetAllMocks());

  it("returns a drawn picture only for the version asked for, and never draws one", async () => {
    vi.mocked(isS3Configured).mockReturnValue(true);
    vi.mocked(getObjectWithMetadata).mockResolvedValue({ body: STORED, metadata: { v: "v1" } } as never);
    expect(await readPreviewImage("document", "read1", "v1")).toBe(STORED);
    expect(await readPreviewImage("document", "read1", "v2")).toBeNull();
    vi.mocked(isS3Configured).mockReturnValue(false);
    expect(await readPreviewImage("document", "read1", "v1")).toBeNull();
    expect(renderHtmlToPng).not.toHaveBeenCalled();
  });

  it("finds one drawn on this machine without storage", async () => {
    vi.mocked(renderHtmlToPng).mockResolvedValue(`data:image/png;base64,${PNG.toString("base64")}`);
    await getPreviewImage(image({ id: "read2" }));
    expect(await readPreviewImage("document", "read2", "v1")).toEqual(PNG);
  });
});
