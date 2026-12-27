import { describe, expect, it, vi } from "vitest";

vi.mock("pdfjs-dist", () => {
  throw new Error("the PDF renderer should not load for a file that is too large");
});

import { isPdf, MAX_PDF_BYTES, PdfPagesError, renderPdfPages } from "../pdf-pages";

describe("pdf-pages", () => {
  it("recognizes a PDF by type or name", () => {
    expect(isPdf({ name: "deck.pdf", type: "" })).toBe(true);
    expect(isPdf({ name: "DECK.PDF", type: "application/octet-stream" })).toBe(true);
    expect(isPdf({ name: "scan", type: "application/pdf" })).toBe(true);
    expect(isPdf({ name: "slide.png", type: "image/png" })).toBe(false);
  });

  it("refuses a PDF over the size limit before loading the renderer", async () => {
    const big = { name: "huge.pdf", size: MAX_PDF_BYTES + 1, type: "application/pdf" } as File;
    await expect(renderPdfPages(big)).rejects.toBeInstanceOf(PdfPagesError);
    await expect(renderPdfPages(big)).rejects.toThrow("huge.pdf is larger than 50 MB.");
  });
});
