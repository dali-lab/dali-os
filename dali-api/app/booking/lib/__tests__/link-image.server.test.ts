import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/pdf/render.server", () => ({ renderHtmlToPng: vi.fn() }));

import { renderHtmlToPng } from "~/lib/pdf/render.server";
import { PANEL_ROWS, linkArt } from "~/booking/lib/link-art";
import {
  PREVIEW_SIZE,
  STRIP_SIZE,
  previewMarkup,
  renderLinkImage,
  stripMarkup,
  stripTiles,
} from "~/booking/lib/link-image.server";

const subject = { id: "link-1", artSalt: null, title: "General meeting", hostName: "Ada Lovelace" };
const PNG = Buffer.from("png-bytes");

beforeEach(() => {
  vi.mocked(renderHtmlToPng).mockReset();
  vi.mocked(renderHtmlToPng).mockResolvedValue(`image/png;base64,${PNG.toString("base64")}`);
});

describe("preview markup", () => {
  it("shows the host and title, escaped", () => {
    const html = previewMarkup({ ...subject, title: "Coffee <& chat>", hostName: 'Ada "AL" Lovelace' });
    expect(html).toContain("Coffee &lt;&amp; chat&gt;");
    expect(html).toContain("Ada &quot;AL&quot; Lovelace");
    expect(html).not.toContain("<& chat>");
  });

  it("draws the link's own panel and corner art", () => {
    const art = linkArt(subject.id);
    const html = previewMarkup(subject);
    for (const t of [...art.panel, ...art.corner]) expect(html).toContain(`fill="${t.hex}"`);
    expect(html).toContain(`width:${PREVIEW_SIZE.w}px;height:${PREVIEW_SIZE.h}px`);
  });

  it("changes with the salt, so Shuffle gives a new image", () => {
    expect(previewMarkup({ ...subject, artSalt: "x" })).not.toBe(previewMarkup(subject));
  });
});

describe("art strip", () => {
  it("uses the panel's bottom row shifted one cell right, on one row", () => {
    const bottom = linkArt(subject.id).panel.filter((t) => t.row === PANEL_ROWS - 1);
    const tiles = stripTiles(linkArt(subject.id).panel);
    expect(tiles).toHaveLength(bottom.length);
    expect(tiles.every((t) => t.row === 0)).toBe(true);
    expect(tiles.map((t) => t.col)).toEqual(bottom.map((t) => t.col + 1));
  });

  it("sits on navy at twice its email size", () => {
    const html = stripMarkup(subject);
    expect(html).toContain("background:#1E5779");
    expect(html).toContain(`width:${STRIP_SIZE.w}px;height:${STRIP_SIZE.h}px`);
  });
});

describe("renderLinkImage", () => {
  it("returns PNG bytes at the right size and caches repeat requests", async () => {
    const s = { ...subject, id: "cache-1" };
    expect(await renderLinkImage("preview", s)).toEqual(PNG);
    expect(await renderLinkImage("preview", s)).toEqual(PNG);
    expect(renderHtmlToPng).toHaveBeenCalledTimes(1);
    expect(vi.mocked(renderHtmlToPng).mock.calls[0][1]).toEqual(PREVIEW_SIZE);
  });

  it("renders the strip separately, and a retitled link re-renders its preview but not its strip", async () => {
    const s = { ...subject, id: "cache-2" };
    await renderLinkImage("strip", s);
    await renderLinkImage("strip", { ...s, title: "Renamed" });
    expect(renderHtmlToPng).toHaveBeenCalledTimes(1);
    expect(vi.mocked(renderHtmlToPng).mock.calls[0][1]).toEqual(STRIP_SIZE);
    await renderLinkImage("preview", s);
    await renderLinkImage("preview", { ...s, title: "Renamed" });
    expect(renderHtmlToPng).toHaveBeenCalledTimes(3);
  });

  it("returns null and caches nothing when the renderer fails", async () => {
    vi.mocked(renderHtmlToPng).mockResolvedValueOnce(null);
    const s = { ...subject, id: "cache-3" };
    expect(await renderLinkImage("preview", s)).toBeNull();
    expect(await renderLinkImage("preview", s)).toEqual(PNG);
  });
});
