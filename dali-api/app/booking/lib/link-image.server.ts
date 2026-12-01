import { renderHtmlToPng } from "~/lib/pdf/render.server";
import { escapeAttr } from "~/email/lib/layout";
import { ART_CELL, PANEL_ROWS, linkArt, tilesToSvg, type ArtTile } from "~/booking/lib/link-art";

export type LinkImageKind = "preview" | "strip";

export type LinkImageSubject = {
  id: string;
  artSalt: string | null;
  title: string;
  hostName: string;
};

const NAVY = "#1E5779";
const TEAL_LIGHT = "#80D5CD";

export const PREVIEW_SIZE = { w: 1200, h: 630 } as const;
// Drawn at twice the size it shows in the email (536 by 28) so it stays sharp on retina screens.
export const STRIP_SIZE = { w: 1072, h: 56 } as const;

export function stripTiles(tiles: ArtTile[]): ArtTile[] {
  return tiles
    .filter((t) => t.row === PANEL_ROWS - 1)
    .map((t) => ({ ...t, row: 0, col: t.col + 1 }));
}

export function stripMarkup(subject: LinkImageSubject): string {
  const svg = tilesToSvg(stripTiles(linkArt(subject.id, subject.artSalt).panel), STRIP_SIZE.h);
  return `<!doctype html><html><body style="margin:0;width:${STRIP_SIZE.w}px;height:${STRIP_SIZE.h}px;background:${NAVY};overflow:hidden">${svg}</body></html>`;
}

export function previewMarkup(subject: LinkImageSubject): string {
  const art = linkArt(subject.id, subject.artSalt);
  const panel = tilesToSvg(art.panel, ART_CELL * 1.5);
  const corner = tilesToSvg(art.corner, ART_CELL * 1.5);
  return `<!doctype html><html><body style="margin:0;width:${PREVIEW_SIZE.w}px;height:${PREVIEW_SIZE.h}px;background:${NAVY};overflow:hidden;position:relative;font-family:Dosis,'Arial Rounded MT Bold',Arial,sans-serif">
<div style="position:absolute;right:0;top:0">${corner}</div>
<div style="position:absolute;left:0;bottom:0">${panel}</div>
<div style="position:absolute;left:80px;top:96px;width:820px">
<div style="font-size:34px;line-height:44px;font-weight:600;color:${TEAL_LIGHT}">${escapeAttr(subject.hostName)}</div>
<div style="margin-top:12px;font-size:84px;line-height:92px;font-weight:700;color:#FFFFFF">${escapeAttr(subject.title)}</div>
<div style="margin-top:20px;font-size:30px;line-height:40px;color:rgba(255,255,255,0.82)">DALI Lab at Dartmouth</div>
</div>
</body></html>`;
}

const cache = new Map<string, Buffer>();
const CACHE_LIMIT = 200;

export const linkImageCacheKey = (kind: LinkImageKind, s: LinkImageSubject) =>
  JSON.stringify([kind, s.id, s.artSalt, kind === "preview" ? s.title : "", kind === "preview" ? s.hostName : ""]);

export async function renderLinkImage(kind: LinkImageKind, subject: LinkImageSubject): Promise<Buffer | null> {
  const key = linkImageCacheKey(kind, subject);
  const hit = cache.get(key);
  if (hit) return hit;
  const dataUrl = await renderHtmlToPng(
    kind === "preview" ? previewMarkup(subject) : stripMarkup(subject),
    kind === "preview" ? PREVIEW_SIZE : STRIP_SIZE,
  );
  if (!dataUrl) return null;
  const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, png);
  return png;
}
