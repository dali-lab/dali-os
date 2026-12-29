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
  it("shows an item's own content in place of the drawing", () => {
    const html = render(item({ preview: { type: "text", lines: [{ kind: "text", text: "Ship the map" }] } }));
    expect(html).toContain("Ship the map");
    expect(html).not.toContain("drawn-preview");
  });

  it("keeps the drawing when there is no content to show", () => {
    expect(render(item())).toContain('data-testid="drawn-preview"');
  });

  it("holds an image's place with its drawing until the picture loads", () => {
    expect(render(item({ kind: "file", title: "photo.png", contentType: "image/png" }))).toContain('data-testid="image-placeholder"');
  });
});
