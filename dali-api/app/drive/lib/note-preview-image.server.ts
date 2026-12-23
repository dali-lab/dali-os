import { createHash } from "node:crypto";
import iconSvg from "../../../public/icon-blue.svg?raw";
import mulishLatin from "~/lib/preview-image/fonts/mulish-latin.woff2?inline";
import mulishLatinExt from "~/lib/preview-image/fonts/mulish-latin-ext.woff2?inline";
import { blocksToFullHtml, type DocBlock } from "~/collab/blocknote-server";
import { NOTE_PREVIEW_HEIGHT, NOTE_PREVIEW_WIDTH } from "~/drive/lib/note-preview";
import type { PageTypography } from "~/drive/lib/page-typography";
import { escapeHtml, printStyles, typographyClasses } from "~/lib/pdf/print-html.server";
import { renderHtmlToPng } from "~/lib/pdf/render.server";

export type NotePreview = { title: string; date: string | null; blocks: DocBlock[]; typography: PageTypography };

const SIZE = { w: NOTE_PREVIEW_WIDTH, h: NOTE_PREVIEW_HEIGHT };

const CALENDAR_ICON =
  '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v4M16 2v4M3 10h18"/><rect width="18" height="18" x="3" y="4" rx="2"/></svg>';

const FRAME_CSS = `
  @font-face { font-family: Mulish; font-weight: 400 800; src: url(${mulishLatinExt}) format("woff2"); unicode-range: U+0100-02BA, U+02BD-02C5, U+1E00-1EFF, U+20A0-20C0; }
  @font-face { font-family: Mulish; font-weight: 400 800; src: url(${mulishLatin}) format("woff2"); unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2212; }
  html, body { width: ${SIZE.w}px; height: ${SIZE.h}px; overflow: hidden; }
  body { position: relative; background: #80D5CD; }
  .tiles { position: absolute; inset: 0; }
  .window { position: absolute; left: 56px; right: 56px; top: 44px; bottom: -40px; overflow: hidden; background: #fff; border: 1px solid #ccd7e2; border-radius: 24px 24px 0 0; box-shadow: 0 12px 40px rgba(19, 41, 58, 0.18); }
  .bar { display: flex; align-items: center; gap: 10px; height: 52px; padding: 0 24px; background: #eef1f5; border-bottom: 1px solid #ccd7e2; }
  .bar i { width: 14px; height: 14px; border-radius: 50%; background: #a9b9c9; }
  .paper { padding: 40px 56px 0; }
  .paper h1 { margin: 0; font-family: var(--doc-font); font-size: 54px; line-height: 1.2; font-weight: 700; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  .meta { display: flex; align-items: center; gap: 10px; margin-top: 14px; font-size: 26px; color: #4d5c69; }
  .note { margin-top: 22px; }
  body .bn-editor, body.doc-small .bn-editor { font-size: 26px; background: transparent; }
  .bn-block-content[data-content-type="heading"] { --level: 1.2em !important; }
  .bn-block-content[data-content-type="heading"] :is(h1, h2, h3, h4, h5, h6) { font-size: 1.2em; }
  .empty i { display: block; height: 14px; margin-top: 24px; border-radius: 7px; background: #e3e9ef; }
  .fade { position: absolute; left: 0; right: 0; bottom: 0; height: 200px; background: linear-gradient(rgba(255,255,255,0), #fff 72%); }
  .logo { position: absolute; right: 88px; bottom: 32px; width: 64px; height: 64px; }
  .logo svg { width: 100%; height: 100%; }
`;

const TILES = `<svg class="tiles" viewBox="0 0 1200 630" fill="#00ADAB" fill-opacity="0.35"><rect width="210" height="210"/><circle cx="315" cy="105" r="105"/><path d="M990 0h210v210A210 210 0 0 1 990 0Z"/><rect x="990" y="420" width="210" height="210"/><path d="M0 420a210 210 0 0 1 210 210H0Z"/></svg>`;

export async function notePreviewMarkup(note: NotePreview): Promise<string> {
  const body =
    note.blocks.length > 0
      ? `<div class="bn-editor">${await blocksToFullHtml(structuredClone(note.blocks))}</div>`
      : '<div class="empty"><i style="width:72%"></i><i style="width:54%"></i><i style="width:63%"></i></div>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" />${printStyles()}<style>${FRAME_CSS}</style></head>
<body class="${typographyClasses(note.typography)}">${TILES}
<div class="window"><div class="bar"><i></i><i></i><i></i></div>
<div class="paper"><h1>${escapeHtml(note.title)}</h1>
${note.date ? `<div class="meta">${CALENDAR_ICON}<span>${escapeHtml(note.date)}</span></div>` : ""}
<div class="note bn-container bn-default-styles">${body}</div></div>
<div class="fade"></div></div><div class="logo">${iconSvg}</div></body></html>`;
}

/** Changes whenever the picture would, so chat apps fetch a new one after an edit. */
export function notePreviewVersion(note: NotePreview): string {
  return createHash("sha256").update(JSON.stringify(note)).digest("hex").slice(0, 16);
}

const CACHE_LIMIT = 100;
const cache = new Map<string, Promise<Buffer | null>>();

async function render(note: NotePreview): Promise<Buffer | null> {
  const dataUrl = await renderHtmlToPng(await notePreviewMarkup(note), SIZE);
  return dataUrl ? Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64") : null;
}

export async function renderNotePreview(note: NotePreview): Promise<Buffer | null> {
  const key = notePreviewVersion(note);
  const hit = cache.get(key);
  if (hit) return hit;
  const work = render(note).catch(() => null);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, work);
  const png = await work;
  if (!png) cache.delete(key);
  return png;
}
