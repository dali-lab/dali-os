import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ findUnique: vi.fn(), isPublicDoc: vi.fn(), readDocAsBlocks: vi.fn(), render: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: { page: { findUnique: h.findUnique } } }));
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: { id: true } }));
vi.mock("~/lib/public-doc.server", () => ({ isPublicDoc: h.isPublicDoc }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: h.readDocAsBlocks }));
vi.mock("~/lib/app-env", () => ({ getFrontendUrl: () => "https://os.test" }));
vi.mock("~/drive/lib/note-preview-image.server", () => ({ renderNotePreview: h.render, notePreviewVersion: () => "v1" }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

import { loader as publicLoader, meta } from "~/routes/documents.$pageId.public";
import { loader as imageLoader } from "~/routes/documents.$pageId.preview-image";

const page = {
  id: "p1",
  title: "Winter scope",
  iconEmoji: null,
  coverImageUrl: null,
  typography: null,
  updatedAt: new Date("2026-12-23T00:00:00Z"),
  meetingOccurrenceStart: new Date("2026-12-23T02:00:00Z"),
};
const paragraph = (text: string, props = {}) => ({ id: text, type: "paragraph", props, content: [{ type: "text", text }], children: [] });
const args = { params: { pageId: "p1" }, request: new Request("https://os.test/documents/p1/public") } as never;
const tagsFor = async () => {
  const data = await publicLoader(args);
  return (meta({ data } as never) as Record<string, string>[]).map((t) => [t.property ?? t.name ?? "title", t.content ?? t.title]);
};

beforeEach(() => {
  vi.clearAllMocks();
  h.findUnique.mockResolvedValue(page);
  h.isPublicDoc.mockResolvedValue(true);
  h.readDocAsBlocks.mockResolvedValue([paragraph("Widgets ship first.")]);
  h.render.mockResolvedValue(Buffer.from("png"));
});

describe("public document link preview tags", () => {
  it("carry the title, summary, canonical link and versioned image", async () => {
    expect(Object.fromEntries(await tagsFor())).toMatchObject({
      title: "Winter scope · DALI OS",
      description: "Widgets ship first.",
      "og:title": "Winter scope",
      "og:description": "Widgets ship first.",
      "og:url": "https://os.test/documents/p1",
      "og:image": "https://os.test/documents/p1/preview.png?v=v1",
      "twitter:card": "summary_large_image",
    });
  });

  it("leave the description out while the summary is an unkept suggestion", async () => {
    h.readDocAsBlocks.mockResolvedValue([paragraph("Draft", { backgroundColor: "enhance-added" })]);
    expect(JSON.stringify(await tagsFor())).not.toMatch(/description|Draft/);
  });

  it("say nothing about a document that isn't public", async () => {
    h.isPublicDoc.mockResolvedValue(false);
    await expect(publicLoader(args)).rejects.toMatchObject({ status: 404 });
    expect(h.readDocAsBlocks).not.toHaveBeenCalled();
    expect(meta({ data: undefined } as never)).toEqual([{ title: "Shared document · DALI OS" }]);
  });
});

describe("GET /documents/:pageId/preview.png", () => {
  it("serves the image, cached briefly so unsharing takes effect", async () => {
    const res = await imageLoader(args);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(h.render).toHaveBeenCalledWith("p1", expect.objectContaining({ title: "Winter scope", date: "Dec 22, 2026" }));
  });

  it.each([
    ["isn't public", () => h.isPublicDoc.mockResolvedValue(false)],
    ["doesn't exist", () => h.findUnique.mockResolvedValue(null)],
  ])("404s without rendering when the document %s", async (_, arrange) => {
    arrange();
    expect((await imageLoader(args)).status).toBe(404);
    expect(h.render).not.toHaveBeenCalled();
  });

  it("titles a blank document and answers 503 when rendering fails", async () => {
    h.findUnique.mockResolvedValue({ ...page, title: " ", meetingOccurrenceStart: null });
    h.render.mockResolvedValue(null);
    expect((await imageLoader(args)).status).toBe(503);
    expect(h.render).toHaveBeenCalledWith("p1", expect.objectContaining({ title: "Untitled", date: null }));
  });
});
