// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { DriveFilters } from "~/components/drive/DriveFilters";
import type { DriveItem } from "~/drive/lib/drive.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const items = [
  { id: "d1", type: "doc", parentFolderId: null },
  { id: "f1", type: "file", parentFolderId: null },
] as unknown as DriveItem[];
const typeOptions = [
  { value: "doc" as const, label: "Documents" },
  { value: "file" as const, label: "Files" },
];
const terms = [
  { id: "t26s", code: "26S", isCurrent: true },
  { id: "t25f", code: "25F" },
];

async function mount(props: Partial<Parameters<typeof DriveFilters>[0]> = {}) {
  const handlers = { onTypeChange: vi.fn(), onTagsChange: vi.fn(), onTermChange: vi.fn() };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(MemoryRouter, null, createElement(DriveFilters, {
        items,
        typeOptions,
        typeValue: "all",
        tags: [{ id: "tg1", label: "Finance", color: null }],
        selectedTagIds: new Set<string>(),
        terms,
        selectedTerm: "t26s",
        ...handlers,
        ...props,
      } as Parameters<typeof DriveFilters>[0])),
    );
  });
  return handlers;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const click = (el: Element | null) => act(async () => (el as HTMLElement).click());
const byText = (sel: string, text: string) =>
  [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim().startsWith(text)) ?? null;

describe("DriveFilters", () => {
  it("puts the term first in the row, as a picker and not a filter", async () => {
    await mount();
    const row = container.querySelector("[data-slot='filter-bar']")!;
    expect(row.querySelector("button")!.getAttribute("aria-label")).toBe("Term");
    expect(row.querySelector("button")!.textContent).toContain("26S (current)");
    await click(container.querySelector("button[aria-haspopup='dialog']"));
    expect(byText("[data-column]", "Term")).toBeNull();
  });

  it("holds the search and what comes after the count", async () => {
    const onChange = vi.fn();
    await mount({ search: { value: "", onChange, placeholder: "Search Drive", testId: "drive-search" }, end: createElement("button", null, "New") });
    expect(container.querySelector("input[data-testid='drive-search']")!.getAttribute("aria-label")).toBe("Search Drive");
    expect(byText("button", "New")).not.toBeNull();
  });

  it("changes only the type when a type is picked", async () => {
    const h = await mount();
    await click(container.querySelector("button[aria-haspopup='dialog']"));
    await click(byText("[data-column]", "Type"));
    await click(byText("[role='option']", "Files"));
    expect(h.onTypeChange).toHaveBeenCalledExactlyOnceWith("file");
    expect(h.onTermChange).not.toHaveBeenCalled();
    expect(h.onTagsChange).not.toHaveBeenCalled();
  });

  it("changes only the term when another term is picked", async () => {
    const h = await mount();
    await click(container.querySelector("button[aria-label='Term']"));
    await click(byText("[role='option']", "25F"));
    expect(h.onTermChange).toHaveBeenCalledExactlyOnceWith("t25f");
    expect(h.onTypeChange).not.toHaveBeenCalled();
    expect(h.onTagsChange).not.toHaveBeenCalled();
  });

  it("keeps the icon each type was given", async () => {
    await mount({ typeOptions: [{ value: "doc", label: "Documents", icon: createElement("i", { "data-icon": "doc" }) }, { value: "file", label: "Files", icon: createElement("i", { "data-icon": "file" }) }] });
    await click(container.querySelector("button[aria-haspopup='dialog']"));
    await click(byText("[data-column]", "Type"));
    expect([...document.querySelectorAll("[role='option'] [data-icon]")].map((i) => i.getAttribute("data-icon"))).toEqual(["doc", "file"]);
  });

  it("changes only the tags when a tag is picked", async () => {
    const h = await mount();
    await click(container.querySelector("button[aria-haspopup='dialog']"));
    await click(byText("[data-column]", "Tags"));
    await click(byText("[role='option']", "Finance"));
    expect(h.onTagsChange).toHaveBeenCalledExactlyOnceWith(["tg1"]);
    expect(h.onTypeChange).not.toHaveBeenCalled();
    expect(h.onTermChange).not.toHaveBeenCalled();
  });
});
