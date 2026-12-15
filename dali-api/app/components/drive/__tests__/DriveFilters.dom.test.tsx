// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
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
      createElement(DriveFilters, {
        items,
        typeOptions,
        typeValue: "all",
        tags: [{ id: "tg1", label: "Finance", color: null }],
        selectedTagIds: new Set<string>(),
        terms,
        selectedTerm: "t26s",
        ...handlers,
        ...props,
      } as Parameters<typeof DriveFilters>[0]),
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
  it("shows the selected term as a pill by default", async () => {
    await mount();
    expect(container.querySelector("button[aria-label^='Term: 26S']")).not.toBeNull();
  });

  it("changes only the type when a type is picked", async () => {
    const h = await mount();
    await click(container.querySelector("button[aria-haspopup='menu']"));
    await click(byText("[role='menuitem']", "Type"));
    await click(byText("[role='option']", "Files"));
    expect(h.onTypeChange).toHaveBeenCalledExactlyOnceWith("file");
    expect(h.onTermChange).not.toHaveBeenCalled();
    expect(h.onTagsChange).not.toHaveBeenCalled();
  });

  it("changes only the term when another term is picked", async () => {
    const h = await mount();
    await click(container.querySelector("button[aria-haspopup='menu']"));
    await click(byText("[role='menuitem']", "Term"));
    await click(byText("[role='option']", "25F"));
    expect(h.onTermChange).toHaveBeenCalledExactlyOnceWith("t25f");
    expect(h.onTypeChange).not.toHaveBeenCalled();
    expect(h.onTagsChange).not.toHaveBeenCalled();
  });

  it("changes only the tags when a tag is picked", async () => {
    const h = await mount();
    await click(container.querySelector("button[aria-haspopup='menu']"));
    await click(byText("[role='menuitem']", "Tags"));
    await click(byText("[role='option']", "Finance"));
    expect(h.onTagsChange).toHaveBeenCalledExactlyOnceWith(["tg1"]);
    expect(h.onTypeChange).not.toHaveBeenCalled();
    expect(h.onTermChange).not.toHaveBeenCalled();
  });
});
