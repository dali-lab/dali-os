// Screen-accurate PDF for a document body — the drop-in the signing routes and
// the receipt email use. Renders the same BlockNote HTML + CSS the editor shows,
// via headless Chromium; if Chromium is unavailable or the render throws, it
// falls back to the pure-JS pdfkit renderer so a download or receipt email never
// hard-fails.

import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import type { DocBlock } from "~/collab/blocknote-server";
import type { PMNode } from "~/collab/export-html";
import { renderProseMirrorToPdf } from "~/collab/export-pdf";
import { documentToPrintHtml } from "./print-html.server";
import { renderHtmlToPdf } from "./render.server";
import type { PageTypography } from "~/drive/lib/page-typography";

export async function renderDocumentPdf(
  title: string,
  body: PMNode | DocBlock[],
  typography?: PageTypography,
): Promise<Buffer> {
  try {
    const html = await documentToPrintHtml(title, ensureBlocks(body), typography);
    return await renderHtmlToPdf(html);
  } catch (err) {
    console.error("[pdf] headless render failed; falling back to pdfkit:", err);
    return renderProseMirrorToPdf(title, body);
  }
}

export function safeFilename(s: string, fallback = "document"): string {
  return s.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 60) || fallback;
}
