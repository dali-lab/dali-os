import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ getObjectBytes: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getObjectBytes } from "~/lib/s3.server";
import { loader } from "~/routes/api.whiteboard.image";

function get(key: string) {
  const url = `http://localhost/api/whiteboard/image?key=${encodeURIComponent(key)}`;
  return loader({ request: new Request(url) });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getObjectBytes).mockResolvedValue({ body: Buffer.from("png"), contentType: "image/png" });
});

describe("GET /api/whiteboard/image", () => {
  it("serves a whiteboard image same-origin", async () => {
    const res = await get("uploads/whiteboard-images/uuid-shape.png");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(getObjectBytes).toHaveBeenCalledWith("uploads/whiteboard-images/uuid-shape.png");
  });

  it("locks the response down so it can only ever be an image", async () => {
    const res = await get("uploads/whiteboard-images/uuid-shape.png");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("Content-Disposition")).toBe("inline");
  });

  it.each(["text/html", "application/xhtml+xml", "text/xml", "text/javascript", "application/pdf", undefined])(
    "refuses a stored %s object without echoing its type",
    async (contentType) => {
      vi.mocked(getObjectBytes).mockResolvedValue({ body: Buffer.from("<script>1</script>"), contentType });
      const res = await get("uploads/whiteboard-images/uuid-page.html");
      expect(res.status).toBe(415);
      expect(res.headers.get("Content-Type")).not.toBe(contentType);
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(await res.text()).not.toContain("script");
    },
  );

  it("normalizes the stored type before serving it", async () => {
    vi.mocked(getObjectBytes).mockResolvedValue({ body: Buffer.from("png"), contentType: "IMAGE/PNG; charset=utf-8" });
    const res = await get("uploads/whiteboard-images/uuid-shape.png");
    expect(res.headers.get("Content-Type")).toBe("image/png");
  });

  it("serves an SVG as a download with a sandbox, never as a page", async () => {
    vi.mocked(getObjectBytes).mockResolvedValue({ body: Buffer.from("<svg/>"), contentType: "image/svg+xml" });
    const res = await get("uploads/whiteboard-images/uuid-logo.svg");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/svg+xml");
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment/);
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("answers 404 when the object is missing", async () => {
    vi.mocked(getObjectBytes).mockRejectedValue(new Error("NoSuchKey"));
    const res = await get("uploads/whiteboard-images/uuid-gone.png");
    expect(res.status).toBe(404);
  });

  it.each([
    "uploads/drive-files/uuid-dataset.zip",
    "uploads/project-files/p1/uuid-recording.mp4",
    "uploads/whiteboard-images/../drive-files/uuid-dataset.zip",
    "whiteboard-images/uuid-shape.png",
  ])("won't read %s into memory", async (key) => {
    const res = await get(key);
    expect(res.status).toBe(400);
    expect(getObjectBytes).not.toHaveBeenCalled();
  });

  it("requires a session", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    const res = await get("uploads/whiteboard-images/uuid-shape.png");
    expect(res.status).toBe(401);
  });
});
