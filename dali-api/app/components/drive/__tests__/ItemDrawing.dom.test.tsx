// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { extensionLabel, ItemDrawing, itemVisual } from "~/components/drive/ItemDrawing";
import type { HomeItem } from "~/drive/lib/space-ui";

const file = (title: string, contentType: string | null = null): HomeItem => ({
  id: "f",
  kind: "file",
  title,
  href: "",
  spaceLabel: "Lab",
  at: new Date().toISOString(),
  contentType,
});
const page = (kind: HomeItem["kind"], notebook?: boolean): HomeItem => ({ ...file("x"), kind, ...(notebook ? { notebook } : {}) });

describe("itemVisual", () => {
  it("draws each page kind its own way", () => {
    expect(itemVisual(page("doc"))).toBe("doc");
    expect(itemVisual(page("doc", true))).toBe("notebook");
    expect(itemVisual(page("form"))).toBe("form");
    expect(itemVisual(page("whiteboard"))).toBe("whiteboard");
    expect(itemVisual(page("slides"))).toBe("slides");
  });

  it.each([
    ["photo.png", "image/png", "image"],
    ["brief.pdf", "application/pdf", "pdf"],
    ["results.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "spreadsheet"],
    ["old.xls", "application/vnd.ms-excel", "spreadsheet"],
    ["export.csv", "text/csv", "spreadsheet"],
    ["script.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "word"],
    ["kickoff.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "presentation"],
    ["test.mp4", "video/mp4", "video"],
    ["call.m4a", "audio/mp4", "audio"],
    ["config.json", "application/json", "text"],
    ["assets.zip", "application/zip", "archive"],
    ["dock.glb", "model/gltf-binary", "model3d"],
    ["pitch.key", "application/x-iwork-keynote-sffkey", "other"],
  ])("draws %s as %s", (title, contentType, expected) => {
    expect(itemVisual(file(title, contentType))).toBe(expected);
  });

  it("falls back to the extension when the stored type is missing", () => {
    expect(itemVisual(file("brief.pdf", "application/octet-stream"))).toBe("pdf");
    expect(itemVisual(file("results.xlsx", null))).toBe("spreadsheet");
  });
});

describe("extensionLabel", () => {
  it("shows a short extension in capitals, else FILE", () => {
    expect(extensionLabel("Pitch draft.key")).toBe("KEY");
    expect(extensionLabel("notes")).toBe("FILE");
    expect(extensionLabel("bundle.sketchfile")).toBe("FILE");
  });
});

describe("ItemDrawing", () => {
  const render = (item: HomeItem) => renderToStaticMarkup(createElement(ItemDrawing, { item }));

  it("labels PDFs, Office files and other files with their type", () => {
    expect(render(file("brief.pdf", "application/pdf"))).toContain(">PDF<");
    expect(render(file("script.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))).toContain(">DOCX<");
    expect(render(file("kickoff.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"))).toContain(">PPTX<");
    expect(render(file("pitch.key"))).toContain(">KEY<");
  });

  it("draws bars for an image and a drawn preview for everything else", () => {
    expect(render(file("photo.png", "image/png"))).toContain('data-testid="image-placeholder"');
    for (const item of [page("doc"), page("doc", true), page("form"), page("whiteboard"), page("slides"), file("call.m4a", "audio/mp4"), file("dock.glb", "model/gltf-binary")]) {
      expect(render(item)).toContain('data-testid="drawn-preview"');
    }
  });
});
