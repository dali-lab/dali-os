// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../use-fetched-json", () => ({ useFetchedJson: () => ({ status: "loading" }) }));

import { RecentPreview } from "../RecentPreview";
import type { HomeItem } from "~/drive/lib/space-ui";

const item = (over: Partial<HomeItem> = {}): HomeItem => ({ id: "d", kind: "doc", title: "Plan", href: "", spaceLabel: "Lab", at: "2026-12-01T00:00:00Z", ...over });
const render = (it: HomeItem) => renderToStaticMarkup(createElement(RecentPreview, { item: it }));

describe("RecentPreview", () => {
  it("shows a document's first lines in place of the drawing", () => {
    const html = render(item({ openingLines: ["Goals", "Ship the map"] }));
    expect(html).toContain("Goals");
    expect(html).toContain("Ship the map");
    expect(html).not.toContain("drawn-preview");
  });

  it("escapes the text", () => {
    expect(render(item({ openingLines: ["<img src=x onerror=alert(1)>"] }))).toContain("&lt;img src=x");
  });

  it("keeps the drawing for a document with no text", () => {
    for (const it of [item(), item({ openingLines: [] })]) {
      expect(render(it)).toContain('data-testid="drawn-preview"');
      expect(render(it)).not.toContain("opening-text");
    }
  });

  it("holds an image's place with its drawing until the picture loads", () => {
    expect(render(item({ kind: "file", title: "photo.png", contentType: "image/png" }))).toContain('data-testid="image-placeholder"');
  });
});
