// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { JourneyModule } from "~/journeys/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const prompt = vi.fn();
const toast = { info: vi.fn(), success: vi.fn(), error: vi.fn() };
const uploadEditorImage = vi.fn();
const renderPdfPages = vi.fn();

vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn(), prompt }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/doc/upload", () => ({
  uploadEditorImage: (...a: unknown[]) => uploadEditorImage(...a),
  uploadErrorMessage: (err: unknown) => (err instanceof Error ? err.message : "Upload failed"),
}));
vi.mock("~/components/slides/pdf-pages", async (orig) => ({
  ...(await orig<typeof import("~/components/slides/pdf-pages")>()),
  renderPdfPages: (...a: unknown[]) => renderPdfPages(...a),
}));
vi.mock("../FullscreenEditor", () => ({ FullscreenEditor: () => null }));
vi.mock("~/components/slides/editor/SlideEditorWorkspace", () => ({ SlideEditorWorkspace: () => null }));
vi.mock("~/components/slides/SlideViewer", () => ({ SlideViewer: () => null }));
vi.mock("~/components/slides/SlideCanvas", () => ({ SlideCanvas: () => null }));

import { SlidesTab } from "../SlidesTab";
import { mod } from "~/journeys/lib/__tests__/fixtures";

let container: HTMLDivElement;
let root: Root;
let current: JourneyModule;

function Harness({ initial }: { initial: JourneyModule }) {
  const [m, setM] = useState(initial);
  current = m;
  return <SlidesTab module={m} onChange={(fn) => setM((prev) => fn(prev))} />;
}

async function mount(initial: JourneyModule = mod("a")) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<Harness initial={initial} />));
}

const buttonByText = (re: RegExp) =>
  Array.from(document.body.querySelectorAll<HTMLElement>("button, [role='menuitem']")).find((b) => re.test(b.textContent ?? ""));
const openMenuItem = async (re: RegExp) => {
  await act(async () => buttonByText(/^Add slides/)!.click());
  await act(async () => buttonByText(re)!.click());
};
const fileInput = () => document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
const choose = async (files: File[]) => {
  const input = fileInput();
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  await act(async () => {});
};
const imageSrcs = () => (current.slides ?? []).map((s) => (s.layout === "image" ? s.image?.src : s.layout));

beforeEach(() => {
  vi.resetAllMocks();
  let n = 0;
  uploadEditorImage.mockImplementation(async () => `/api/upload/raw?key=uploads%2Fdoc-images%2F${++n}.png`);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("SlidesTab adding slides", () => {
  it("offers building from scratch, uploading and a link", async () => {
    await mount();
    await act(async () => buttonByText(/^Add slides/)!.click());
    expect(buttonByText(/Start from scratch/)).toBeTruthy();
    expect(buttonByText(/Upload a PDF or images/)).toBeTruthy();
    expect(buttonByText(/From a Google Slides or image link/)).toBeTruthy();
    expect(fileInput().accept).toContain("application/pdf");
    expect(fileInput().multiple).toBe(true);
  });

  it("starts a blank deck from scratch", async () => {
    await mount();
    await openMenuItem(/Start from scratch/);
    expect(current.slides?.map((s) => s.layout)).toEqual(["title", "content"]);
  });

  it("turns uploaded images into image slides in the order chosen", async () => {
    await mount();
    await choose([new File(["a"], "intro-slide.png", { type: "image/png" }), new File(["b"], "two.jpg", { type: "image/jpeg" })]);
    expect(uploadEditorImage).toHaveBeenCalledTimes(2);
    expect(current.slides).toHaveLength(2);
    expect(current.slides!.every((s) => s.layout === "image" && s.title === "")).toBe(true);
    expect(current.slides![0]!.image).toEqual({ src: expect.stringContaining("uploads"), alt: "intro slide" });
    expect(toast.success).toHaveBeenCalledWith("Added 2 slides.", expect.anything());
  });

  it("turns each PDF page into a slide and adds them after the existing ones", async () => {
    await mount(mod("a", [], { slides: [{ id: "s0", layout: "title", title: "Hi" }] }));
    renderPdfPages.mockResolvedValue([
      new File(["1"], "deck-001.png", { type: "image/png" }),
      new File(["2"], "deck-002.png", { type: "image/png" }),
      new File(["3"], "deck-003.png", { type: "image/png" }),
    ]);
    await choose([new File(["%PDF"], "deck.pdf", { type: "application/pdf" })]);
    expect(renderPdfPages).toHaveBeenCalledOnce();
    expect(imageSrcs()).toEqual([
      "title",
      "/api/upload/raw?key=uploads%2Fdoc-images%2F1.png",
      "/api/upload/raw?key=uploads%2Fdoc-images%2F2.png",
      "/api/upload/raw?key=uploads%2Fdoc-images%2F3.png",
    ]);
  });

  it("refuses other file types and adds nothing", async () => {
    await mount();
    await choose([new File(["x"], "notes.docx", { type: "application/msword" })]);
    expect(toast.error).toHaveBeenCalledWith("Choose a PDF or PNG, JPG, WebP or GIF images.");
    expect(uploadEditorImage).not.toHaveBeenCalled();
    expect(current.slides).toBeUndefined();
  });

  it("adds nothing when an upload fails", async () => {
    await mount();
    uploadEditorImage.mockRejectedValue(new Error("Storage is down"));
    await choose([new File(["a"], "a.png", { type: "image/png" })]);
    expect(toast.error).toHaveBeenCalledWith("Storage is down", expect.anything());
    expect(current.slides).toBeUndefined();
  });

  it("copies slides from a link through the server", async () => {
    await mount();
    prompt.mockResolvedValue(" https://docs.google.com/presentation/d/abc/edit ");
    const fetchMock = vi.fn(async () =>
      Response.json({ images: [{ src: "/api/upload/raw?key=uploads%2Fs1.png", alt: "Intro" }], failed: 1, truncated: false }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await openMenuItem(/From a Google Slides or image link/);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledWith("/api/slides/import-link", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({
      url: "https://docs.google.com/presentation/d/abc/edit",
    });
    expect(current.slides![0]).toMatchObject({ layout: "image", image: { src: "/api/upload/raw?key=uploads%2Fs1.png", alt: "Intro" } });
    expect(toast.success).toHaveBeenCalledWith("Added 1 slide. 1 slide couldn't be copied.", expect.anything());
  });

  it("shows the server's reason when a link can't be copied", async () => {
    await mount();
    prompt.mockResolvedValue("https://docs.google.com/presentation/d/private/edit");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Share it first." }, { status: 400 })));
    await openMenuItem(/From a Google Slides or image link/);
    await act(async () => {});
    expect(toast.error).toHaveBeenCalledWith("Share it first.", expect.anything());
    expect(current.slides).toBeUndefined();
  });

  it("does nothing when the link prompt is cancelled", async () => {
    await mount();
    prompt.mockResolvedValue(null);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await openMenuItem(/From a Google Slides or image link/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
