import { describe, expect, it } from "vitest";
import {
  categorize,
  canPreviewInline,
  getExtension,
  inlineContentType,
  resolveContentType,
  textFormat,
  versionContentType,
  type FileCategory,
} from "./file-type";

describe("getExtension", () => {
  it("returns the lowercased extension with a leading dot", () => {
    expect(getExtension("Report.PDF")).toBe(".pdf");
    expect(getExtension("archive.tar.gz")).toBe(".gz");
  });
  it("returns empty string when there is no extension", () => {
    expect(getExtension("Makefile")).toBe("");
  });
});

describe("resolveContentType", () => {
  it("prefers a real provided content type", () => {
    expect(resolveContentType("x.bin", "image/png")).toBe("image/png");
  });
  it("falls back to the extension when content type is missing", () => {
    expect(resolveContentType("photo.png")).toBe("image/png");
  });
  it("falls back to the extension when content type is octet-stream", () => {
    // uploads default to octet-stream when the browser reports no File.type
    expect(resolveContentType("doc.pdf", "application/octet-stream")).toBe("application/pdf");
  });
  it("keeps octet-stream when the extension is unknown", () => {
    expect(resolveContentType("blob.xyz", "application/octet-stream")).toBe(
      "application/octet-stream",
    );
  });
});

describe("resolveContentType for text files the browser mislabels", () => {
  it.each([
    ["budget.csv", "application/vnd.ms-excel", "text/csv"],
    ["budget.csv", "text/plain", "text/csv"],
    ["budget.tsv", "", "text/tab-separated-values"],
    ["README.md", "application/octet-stream", "text/markdown"],
    ["README.markdown", "text/plain; charset=utf-8", "text/markdown"],
    ["old.xls", "application/vnd.ms-excel", "application/vnd.ms-excel"],
    ["notes.txt", "text/plain", "text/plain"],
    ["scan.pdf", "binary/octet-stream", "application/pdf"],
  ])("%s sent as %s is %s", (name, provided, expected) => {
    expect(resolveContentType(name, provided)).toBe(expected);
  });
});

describe("versionContentType", () => {
  it("resolves from the uploaded name and is null when nothing is known", () => {
    expect(versionContentType({ fileName: "a.pdf", contentType: "application/octet-stream" })).toBe("application/pdf");
    expect(versionContentType({ fileName: "a.xyz", contentType: null })).toBeNull();
    expect(versionContentType(null)).toBeNull();
  });
});

describe("inlineContentType", () => {
  it.each([
    ["a.csv", "text/csv", "text/plain; charset=utf-8"],
    ["a.md", null, "text/plain; charset=utf-8"],
    ["a.ics", "text/calendar", "text/plain; charset=utf-8"],
    ["a.html", "text/html", "text/html"],
    ["a.json", "application/json", "application/json"],
    ["a.pdf", "application/octet-stream", "application/pdf"],
    ["a.xyz", null, undefined],
  ])("serves %s (%s) as %s", (name, provided, expected) => {
    expect(inlineContentType(name, provided)).toBe(expected);
  });
});

describe("textFormat", () => {
  it.each([
    ["a.csv", null, "table"],
    ["a.tsv", null, "table"],
    ["renamed", "text/csv; charset=utf-8", "table"],
    ["a.md", null, "markdown"],
    ["a.txt", null, "plain"],
    ["a.json", null, "plain"],
  ])("%s (%s) is %s", (fileName, contentType, expected) => {
    expect(textFormat({ fileName, contentType })).toBe(expected);
  });
});

describe("categorize", () => {
  const cases: Array<[string, string | null | undefined, FileCategory]> = [
    // MIME-driven
    ["a.bin", "image/jpeg", "image"],
    ["a.bin", "video/mp4", "video"],
    ["a.bin", "audio/mpeg", "audio"],
    ["a.bin", "application/pdf", "pdf"],
    ["a.bin", "text/csv", "text"],
    ["a.bin", "application/json", "text"],
    ["a.bin", "model/gltf-binary", "model3d"],
    ["a.bin", "application/zip", "archive"],
    [
      "a.bin",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "office",
    ],
    ["a.bin", "application/x-figma", "other"],
    // extension-driven (no content type)
    ["photo.PNG", null, "image"],
    ["clip.mov", null, "video"],
    ["notes.md", null, "text"],
    ["deck.pptx", null, "office"],
    ["model.stl", null, "model3d"],
    ["bundle.7z", null, "archive"],
    ["mystery.xyz", null, "other"],
    // octet-stream recovers via extension
    ["doc.pdf", "application/octet-stream", "pdf"],
    // real MIME wins over a misleading extension
    ["invoice.pdf", "image/png", "image"],
  ];
  it.each(cases)("categorize(%s, %s) → %s", (fileName, contentType, expected) => {
    expect(categorize({ fileName, contentType })).toBe(expected);
  });
});

describe("canPreviewInline", () => {
  it("is true for the categories with a real inline viewer", () => {
    for (const c of ["image", "video", "audio", "pdf", "text"] as FileCategory[]) {
      expect(canPreviewInline(c)).toBe(true);
    }
  });
  it("is false for categories that fall back to download", () => {
    for (const c of ["office", "archive", "model3d", "other"] as FileCategory[]) {
      expect(canPreviewInline(c)).toBe(false);
    }
  });
});
