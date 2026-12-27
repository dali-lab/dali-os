// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

const h = vi.hoisted(() => ({ finish: null as null | ((src: string) => void), slides: [] as any[] }));
vi.mock("~/components/doc", () => ({
  DocEditor: () => null,
  IMAGE_UPLOAD_ACCEPT: "image/*",
  uploadEditorImage: () => new Promise<string>((r) => (h.finish = r)),
}));
vi.mock("~/components/slides/SlideCanvas", () => ({ SlideCanvas: () => null }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ info: vi.fn(), error: vi.fn() }) }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn(async () => true) }) }));

import { SlideEditorWorkspace } from "../SlideEditorWorkspace";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Host() {
  const [slides, setSlides] = useState<any[]>([
    { id: "s1", layout: "image", title: "Old caption", notes: "", image: { src: "", alt: "" } },
    { id: "s2", layout: "image", title: "Second", notes: "", image: { src: "", alt: "" } },
  ]);
  h.slides = slides;
  return createElement(SlideEditorWorkspace, { slides, initialSlideId: "s1", onChangeSlides: setSlides } as never);
}

const type = (label: string, value: string) => {
  const field = [...container.querySelectorAll("label")].find((l) => l.textContent?.includes(label))!.querySelector("input, textarea") as HTMLInputElement;
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const pickFile = async () => {
  const file = container.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(file, "files", { value: [new File(["x"], "a.png", { type: "image/png" })], configurable: true });
  await act(async () => void file.dispatchEvent(new Event("change", { bubbles: true })));
  expect(h.finish).not.toBeNull();
};

it("keeps what was typed while the image uploads", async () => {
  act(() => root.render(createElement(Host)));
  await pickFile();
  type("Caption", "New caption");
  type("Notes", "Say hello");
  expect(h.slides[0]).toMatchObject({ title: "New caption", notes: "Say hello" });
  await act(async () => h.finish!("https://cdn.example/a.png"));
  expect(h.slides[0]).toMatchObject({ title: "New caption", notes: "Say hello", image: { src: "https://cdn.example/a.png" } });
});

it("puts the image on the slide it was picked for after moving to another", async () => {
  act(() => root.render(createElement(Host)));
  await pickFile();
  type("Caption", "New caption");
  await act(async () => [...container.querySelectorAll<HTMLElement>("ol li button")].find((b) => /slide 2/i.test(b.getAttribute("aria-label") ?? b.textContent ?? ""))!.click());
  type("Caption", "Second caption");
  await act(async () => h.finish!("https://cdn.example/a.png"));
  expect(h.slides).toMatchObject([
    { title: "New caption", image: { src: "https://cdn.example/a.png" } },
    { title: "Second caption", image: { src: "" } },
  ]);
});
