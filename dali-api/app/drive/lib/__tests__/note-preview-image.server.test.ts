import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/pdf/render.server", () => ({ renderHtmlToPng: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({ getObjectBytes: vi.fn(), isS3Configured: () => false }));

import { renderHtmlToPng } from "~/lib/pdf/render.server";
import { notePreviewMarkup, notePreviewVersion, renderNotePreview, type NotePreview } from "~/drive/lib/note-preview-image.server";

const PNG = Buffer.from("png-bytes");
const note = (over: Partial<NotePreview> = {}): NotePreview => ({
  title: "Winter scope",
  date: "Dec 22, 2026",
  blocks: [{ id: "b1", type: "paragraph", props: {}, content: [{ type: "text", text: "Widgets ship first.", styles: {} }], children: [] }],
  typography: { font: "default", smallText: false, fullWidth: false } as NotePreview["typography"],
  ...over,
});

beforeEach(() => {
  vi.mocked(renderHtmlToPng).mockReset();
  vi.mocked(renderHtmlToPng).mockResolvedValue(`image/png;base64,${PNG.toString("base64")}`);
});

describe("notePreviewMarkup", () => {
  it("draws the title, date and note text with the editor's markup", async () => {
    const html = await notePreviewMarkup(note());
    expect(html).toContain("<h1>Winter scope</h1>");
    expect(html).toContain("Dec 22, 2026");
    expect(html).toMatch(/bn-block-content[\s\S]*Widgets ship first\./);
  });

  it("escapes the title", async () => {
    expect(await notePreviewMarkup(note({ title: "<img src=x> & co" }))).toContain("<h1>&lt;img src=x&gt; &amp; co</h1>");
  });

  it("carries its own font, so the render needs no network", async () => {
    const html = await notePreviewMarkup(note());
    expect(html).toContain("url(data:font/woff2;base64,");
    expect(html).not.toMatch(/url\(["']?https?:/);
  });

  it("shows placeholder lines for an empty note and no date for a plain document", async () => {
    const html = await notePreviewMarkup(note({ blocks: [], date: null }));
    expect(html).toContain('<div class="empty">');
    expect(html).not.toContain('<div class="meta">');
  });

  it("follows the page's font", async () => {
    const typography = { ...note().typography, font: "serif" } as NotePreview["typography"];
    expect(await notePreviewMarkup(note({ typography }))).toContain('<body class="doc-font-serif">');
  });
});

describe("renderNotePreview", () => {
  it("renders once for requests that arrive together or later", async () => {
    const n = note({ title: "cache-1" });
    expect(await Promise.all([renderNotePreview("p1", n), renderNotePreview("p1", n)])).toEqual([PNG, PNG]);
    expect(await renderNotePreview("p1", n)).toEqual(PNG);
    expect(renderHtmlToPng).toHaveBeenCalledTimes(1);
    expect(vi.mocked(renderHtmlToPng).mock.calls[0]![1]).toEqual({ w: 1200, h: 630 });
  });

  it("renders again after an edit, under a new version", async () => {
    await renderNotePreview("p1", note({ title: "cache-2" }));
    await renderNotePreview("p1", note({ title: "cache-2 edited" }));
    expect(renderHtmlToPng).toHaveBeenCalledTimes(2);
    expect(notePreviewVersion(note())).toBe(notePreviewVersion(note()));
    expect(notePreviewVersion(note({ blocks: [] }))).not.toBe(notePreviewVersion(note()));
  });

  it("keeps nothing when a render fails", async () => {
    const n = note({ title: "cache-3" });
    vi.mocked(renderHtmlToPng).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("no browser"));
    expect(await renderNotePreview("p1", n)).toBeNull();
    expect(await renderNotePreview("p1", n)).toBeNull();
    expect(await renderNotePreview("p1", n)).toEqual(PNG);
  });
});
