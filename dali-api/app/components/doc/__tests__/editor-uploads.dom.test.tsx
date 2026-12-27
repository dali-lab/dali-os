// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

const h = vi.hoisted(() => ({ finish: null as null | ((src: string) => void), fail: null as null | ((e: Error) => void), toast: vi.fn() }));
vi.mock("../upload", () => ({
  IMAGE_UPLOAD_ACCEPT: "image/*",
  uploadEditorImage: () => new Promise<string>((resolve, reject) => ((h.finish = resolve), (h.fail = reject))),
}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ info: vi.fn(), error: h.toast }) }));

import { FeatureEditor } from "../components/editors/FeatureEditor";
import { Field } from "../components/editors/Field";
import { GalleryEditor } from "../components/editors/GalleryEditor";
import { LinksEditor } from "../components/editors/LinksEditor";
import type { ComponentData } from "../components/kinds";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const URL_ = "https://cdn.example/a.png";
let container: HTMLDivElement;
let root: Root;
const onSave = vi.fn();
beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  onSave.mockReset();
  h.toast.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Host({ Editor, start }: { Editor: typeof GalleryEditor; start: ComponentData }) {
  const [draft, setDraft] = useState(start);
  return createElement(Editor, { draft, setDraft, onSave, onClose: vi.fn() });
}
const pick = () =>
  act(async () => {
    const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "a.png", { type: "image/png" })], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
const done = () => act(async () => container.querySelector<HTMLButtonElement>(".dali-cmp-foot .dali-cmp-done")!.click());

const cases: { name: string; Editor: typeof GalleryEditor; start: ComponentData; open: () => Promise<unknown>; image: (d: ComponentData) => string | undefined }[] = [
  {
    name: "gallery",
    Editor: GalleryEditor,
    start: { fields: {}, items: [{ title: "Poster", image: "", href: "" }] },
    open: () => act(async () => container.querySelector<HTMLInputElement>(".dali-cmp-piece--edit input")!.focus()),
    image: (d: ComponentData) => d.items[0]!.image,
  },
  {
    name: "feature",
    Editor: FeatureEditor,
    start: { fields: { title: "Show", image: "" }, items: [] },
    open: async () => {},
    image: (d: ComponentData) => d.fields.image,
  },
  {
    name: "resource list",
    Editor: LinksEditor,
    start: { fields: {}, items: [{ title: "Docs", href: "https://x.example", image: "" }] },
    open: () => act(async () => container.querySelector<HTMLButtonElement>("[aria-label='Edit Docs']")!.click()),
    image: (d: ComponentData) => d.items[0]!.image,
  },
];

describe.each(cases)("uploading an image in the $name", ({ Editor, start, open, image }) => {
  beforeEach(async () => {
    act(() => root.render(createElement(Host, { Editor, start })));
    await open();
    await pick();
  });

  it("keeps Done from saving the block without it", async () => {
    await done();
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => h.finish!(URL_));
    await done();
    expect(image(onSave.mock.calls[0]![0])).toBe(URL_);
  });

  it("says when it fails, and Done works again", async () => {
    await act(async () => h.fail!(new Error("Too big")));
    expect(h.toast).toHaveBeenCalledWith("Upload failed.");
    await done();
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe("changing the gallery while an image uploads", () => {
  const start = { fields: {}, items: ["One", "Two", "Three"].map((title) => ({ title, image: "", href: "" })) };
  const titleBox = (title: string) =>
    [...container.querySelectorAll<HTMLInputElement>("input[aria-label$=' title']")].find((el) => el.value === title)!;
  const press = (label: string, key: string) =>
    act(async () => {
      container.querySelector(`[aria-label^="Reorder ${label}"]`)!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].filter((b) => b.textContent === label).at(-1)!;
  const remove = async (title: string) => {
    await act(async () => titleBox(title).focus());
    await act(async () => button("Delete").click());
  };
  const images = async () => {
    await act(async () => h.finish!(URL_));
    await done();
    return (onSave.mock.calls[0]![0] as ComponentData).items.map((it) => [it.title, it.image]);
  };
  beforeEach(async () => {
    act(() => root.render(createElement(Host, { Editor: GalleryEditor, start })));
    await act(async () => titleBox("Two").focus());
    await pick();
  });

  it("keeps the image on its piece when that piece moves", async () => {
    await press("Two", "ArrowRight");
    expect(await images()).toEqual([["One", ""], ["Three", ""], ["Two", URL_]]);
  });

  it("keeps it on its piece when another piece moves past it", async () => {
    await press("One", "ArrowRight");
    expect(await images()).toEqual([["Two", URL_], ["One", ""], ["Three", ""]]);
  });

  it("keeps it on its piece when one before it is deleted", async () => {
    await remove("One");
    expect(await images()).toEqual([["Two", URL_], ["Three", ""]]);
  });

  it("goes nowhere when its own piece is deleted", async () => {
    await remove("Two");
    expect(await images()).toEqual([["One", ""], ["Three", ""]]);
  });

  it("finds its piece again when the delete is undone", async () => {
    await remove("Two");
    await act(async () => h.toast.mock.calls[0]![1].actions[0].onClick());
    expect(await images()).toEqual([["One", ""], ["Two", URL_], ["Three", ""]]);
  });
});

describe("uploading an image in a plain field", () => {
  const onChange = vi.fn();
  const onUploading = vi.fn();
  beforeEach(async () => {
    onChange.mockReset();
    onUploading.mockReset();
    act(() => root.render(createElement(Field, { def: { key: "image", label: "Image", type: "image" }, value: "", onChange, onUploading })));
    await pick();
  });

  it("tells the form while it runs", async () => {
    expect(onUploading.mock.calls).toEqual([[true]]);
    await act(async () => h.finish!(URL_));
    expect(onChange).toHaveBeenCalledWith(URL_);
    expect(onUploading.mock.calls).toEqual([[true], [false]]);
  });

  it("says when it fails", async () => {
    await act(async () => h.fail!(new Error("Too big")));
    expect(h.toast).toHaveBeenCalledWith("Upload failed.");
    expect(onChange).not.toHaveBeenCalled();
    expect(onUploading.mock.calls).toEqual([[true], [false]]);
  });
});
