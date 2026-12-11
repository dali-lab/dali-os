import { copyImagesIntoDali, type ImageDeps } from "~/lib/markdown-images.server";
import type { SlideImage } from "./types";

export const SLIDE_IMAGE_PREFIX = "uploads/doc-images/slides/";
export const MAX_LINK_SLIDES = 150;
const FETCH_TIMEOUT_MS = 15_000;

export function googleSlidesDeckId(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "docs.google.com") return null;
  const match = /^\/presentation(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]{20,})(?:\/|$)/.exec(parsed.pathname);
  if (!match || /\/export\//.test(parsed.pathname)) return null;
  return match[1]!;
}

const decodeEntities = (text: string) =>
  text
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

function textOutsideTags(html: string): string {
  let out = "";
  let inTag = false;
  for (const ch of html) {
    if (ch === "<") inTag = true;
    else if (ch === ">") inTag = false;
    else if (!inTag) out += ch;
  }
  return out;
}

/** The slides of a Google Slides "htmlpresent" page, in order: each page id and its visible text. */
export function parseGooglePresentPages(html: string): { pageId: string; text: string }[] {
  const pages: { pageId: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const part of html.split(/<section class="slide-content"/).slice(1)) {
    const pageId = /[?&]pageid=([A-Za-z0-9_.-]+)/.exec(part)?.[1];
    if (!pageId || seen.has(pageId)) continue;
    seen.add(pageId);
    const body = part.slice(0, part.indexOf("</section>") === -1 ? undefined : part.indexOf("</section>"));
    const text = decodeEntities(
      [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)]
        .map((m) => textOutsideTags(m[1]!).trim())
        .filter(Boolean)
        .join(" "),
    )
      .replace(/[<>]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    pages.push({ pageId, text });
  }
  return pages;
}

export class SlideImportError extends Error {}

export type LinkImport = { images: SlideImage[]; failed: number; truncated: boolean };

/**
 * Copies a link into DALI as slide images: every slide of a Google Slides deck anyone with the
 * link can view, or the one image a direct image link points at.
 */
export async function importSlidesFromLink(url: string, deps: Partial<ImageDeps> = {}): Promise<LinkImport> {
  const fetcher = deps.fetch ?? fetch;
  const deckId = googleSlidesDeckId(url);
  if (!deckId) {
    const [copied] = await copyImagesIntoDali([url.trim()], { uploadPrefix: SLIDE_IMAGE_PREFIX, deps });
    if (!copied || "fail" in copied) {
      throw new SlideImportError("That link isn't a Google Slides deck or an image we could copy.");
    }
    return { images: [{ src: copied.url, alt: "" }], failed: 0, truncated: false };
  }

  const res = await fetcher(`https://docs.google.com/presentation/d/${deckId}/htmlpresent`, {
    signal: AbortSignal.timeout(deps.timeoutMs ?? FETCH_TIMEOUT_MS),
  }).catch(() => null);
  const html = res?.ok ? await res.text() : "";
  const pages = parseGooglePresentPages(html);
  if (pages.length === 0) {
    throw new SlideImportError("We couldn't open that deck. In Google Slides, share it so anyone with the link can view, then try again.");
  }

  const kept = pages.slice(0, MAX_LINK_SLIDES);
  const copied = await copyImagesIntoDali(
    kept.map((p) => `https://docs.google.com/presentation/d/${deckId}/export/png?pageid=${encodeURIComponent(p.pageId)}`),
    { uploadPrefix: SLIDE_IMAGE_PREFIX, deps },
  );
  const images: SlideImage[] = [];
  copied.forEach((c, i) => {
    if ("url" in c) images.push({ src: c.url, alt: kept[i]!.text.slice(0, 300) });
  });
  if (images.length === 0) throw new SlideImportError("We couldn't copy any slides from that deck. Try again in a minute.");
  return { images, failed: kept.length - images.length, truncated: pages.length > kept.length };
}
