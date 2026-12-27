// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../use-fetched-json", () => ({ useFetchedJson: () => ({ status: "loading" }) }));

import { extensionLabel, RecentPreview, recentVisual } from "../RecentPreview";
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

describe("recentVisual", () => {
  it("draws each page kind its own way", () => {
    expect(recentVisual(page("doc"))).toBe("doc");
    expect(recentVisual(page("doc", true))).toBe("notebook");
    expect(recentVisual(page("form"))).toBe("form");
    expect(recentVisual(page("whiteboard"))).toBe("whiteboard");
    expect(recentVisual(page("slides"))).toBe("slides");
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
    expect(recentVisual(file(title, contentType))).toBe(expected);
  });

  it("falls back to the extension when the stored type is missing", () => {
    expect(recentVisual(file("brief.pdf", "application/octet-stream"))).toBe("pdf");
    expect(recentVisual(file("results.xlsx", null))).toBe("spreadsheet");
  });
});

describe("extensionLabel", () => {
  it("shows a short extension in capitals, else FILE", () => {
    expect(extensionLabel("Pitch draft.key")).toBe("KEY");
    expect(extensionLabel("notes")).toBe("FILE");
    expect(extensionLabel("bundle.sketchfile")).toBe("FILE");
  });
});

describe("RecentPreview", () => {
  const render = (item: HomeItem) => renderToStaticMarkup(createElement(RecentPreview, { item }));

  it("labels PDFs, Office files and other files with their type", () => {
    expect(render(file("brief.pdf", "application/pdf"))).toContain(">PDF<");
    expect(render(file("script.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))).toContain(">DOCX<");
    expect(render(file("kickoff.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"))).toContain(">PPTX<");
    expect(render(file("pitch.key"))).toContain(">KEY<");
  });

  it("shows the image placeholder until the picture loads, and a drawn preview for everything else", () => {
    expect(render(file("photo.png", "image/png"))).toContain('data-testid="image-placeholder"');
    for (const item of [page("doc"), page("doc", true), page("form"), page("whiteboard"), page("slides"), file("call.m4a", "audio/mp4"), file("dock.glb", "model/gltf-binary")]) {
      expect(render(item)).toContain('data-testid="drawn-preview"');
    }
  });
});
