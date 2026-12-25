// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

import type { PageMenuItems } from "~/components/shell/page-menu";
vi.mock("~/components/shell/page-bar-slot", () => ({
  PageBarMenuItems: ({ items }: { items: PageMenuItems }) =>
    createElement("div", null, items.flatMap((i) => (i && "rows" in i ? i.rows : [])).map((i) => "onSelect" in i && createElement("button", { key: i.key, onClick: i.onSelect }, i.label))),
}));

import { DeckDownloadItems } from "../DeckDownloadItems";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const assign = vi.fn();
beforeEach(() => {
  container = document.createElement("div");
  root = createRoot(container);
  vi.stubGlobal("location", { assign });
  assign.mockClear();
});
afterEach(() => act(() => root.unmount()));

const items = (canExportNotes: boolean) => {
  act(() => root.render(createElement(DeckDownloadItems, { pageId: "p 1", canExportNotes })));
  return [...container.querySelectorAll("button")];
};

describe("DeckDownloadItems", () => {
  it("puts every format in one Download menu", () => {
    const [pdf, pptx] = items(false);
    expect([pdf.textContent, pptx.textContent]).toEqual(["PDF", "PowerPoint"]);
    act(() => pptx.click());
    expect(assign).toHaveBeenCalledWith("/slides/p 1/export.pptx");
    act(() => pdf.click());
    expect(assign).toHaveBeenCalledWith("/slides/p%201/export.pdf");
  });

  it("offers notes only to people who can edit", () => {
    expect(items(false).map((b) => b.textContent)).not.toContain("PDF with notes");
    const all = items(true);
    expect(all.map((b) => b.textContent)).toEqual(["PDF", "PDF with notes", "PowerPoint"]);
    act(() => all[1].click());
    expect(assign).toHaveBeenCalledWith("/slides/p%201/export.pdf?notes=1");
  });
});
