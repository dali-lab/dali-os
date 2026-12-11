export const MAX_PDF_BYTES = 50 * 1024 * 1024;
export const MAX_PDF_PAGES = 150;
const PAGE_WIDTH_PX = 1920;

export class PdfPagesError extends Error {}

export function isPdf(file: { name: string; type: string }): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

/** Draws each page of a PDF to a PNG in the browser. */
export async function renderPdfPages(file: File, onPage?: (done: number, total: number) => void): Promise<File[]> {
  if (file.size > MAX_PDF_BYTES) throw new PdfPagesError(`${file.name} is larger than ${MAX_PDF_BYTES / (1024 * 1024)} MB.`);
  const pdfjs = await import("pdfjs-dist");
  const { default: workerSrc } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, enableXfa: false }).promise;
  } catch {
    throw new PdfPagesError(`${file.name} couldn't be read. Check that it's a PDF.`);
  }
  try {
    if (doc.numPages > MAX_PDF_PAGES) throw new PdfPagesError(`${file.name} has more than ${MAX_PDF_PAGES} pages.`);
    const base = file.name.replace(/\.pdf$/i, "");
    const pages: File[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const unscaled = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: PAGE_WIDTH_PX / unscaled.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      page.cleanup();
      if (!blob) throw new PdfPagesError(`Page ${n} of ${file.name} couldn't be drawn.`);
      pages.push(new File([blob], `${base}-${String(n).padStart(3, "0")}.png`, { type: "image/png" }));
      onPage?.(n, doc.numPages);
    }
    return pages;
  } finally {
    void doc.destroy();
  }
}
