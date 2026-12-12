import { describe, expect, it, vi } from "vitest";

const getDocument = vi.fn();
vi.mock("pdfjs-dist", () => ({ getDocument, GlobalWorkerOptions: {} }));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/worker.js" }));

import { PdfPagesError, renderPdfPages } from "../pdf-pages";

describe("renderPdfPages", () => {
  const file = () => new File([new Uint8Array([37, 80, 68, 70])], "deck.pdf", { type: "application/pdf" });

  it("opens the PDF with XFA forms turned off and frees the task when it can't be read", async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    getDocument.mockReturnValue({ promise: Promise.reject(new Error("bad pdf")), destroy });

    await expect(renderPdfPages(file())).rejects.toBeInstanceOf(PdfPagesError);
    expect(getDocument).toHaveBeenCalledWith(expect.objectContaining({ enableXfa: false }));
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("frees the loading task when the PDF has too many pages", async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 151 }), destroy });

    await expect(renderPdfPages(file())).rejects.toThrow("has more than 150 pages");
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
