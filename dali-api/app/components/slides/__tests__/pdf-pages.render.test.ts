import { describe, expect, it, vi } from "vitest";

const getDocument = vi.fn();
vi.mock("pdfjs-dist", () => ({ getDocument, GlobalWorkerOptions: {} }));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/worker.js" }));

import { PdfPagesError, renderPdfPages } from "../pdf-pages";

describe("renderPdfPages", () => {
  it("opens the PDF with script evaluation and XFA forms turned off", async () => {
    getDocument.mockReturnValue({ promise: Promise.reject(new Error("bad pdf")) });
    const file = new File([new Uint8Array([37, 80, 68, 70])], "deck.pdf", { type: "application/pdf" });

    await expect(renderPdfPages(file)).rejects.toBeInstanceOf(PdfPagesError);
    expect(getDocument).toHaveBeenCalledWith(expect.objectContaining({ isEvalSupported: false, enableXfa: false }));
  });
});
