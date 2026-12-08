// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

const submit = vi.fn();
vi.mock("react-router", () => ({ useFetcher: () => ({ submit, data: undefined }) }));
const upload = vi.fn();
vi.mock("~/education/lib/upload-offering-image", () => ({
  OFFERING_IMAGE_ACCEPT: "image/png",
  uploadOfferingImage: (...args: unknown[]) => upload(...args),
}));

import { OfferingPhotosField, type OfferingPhoto } from "../OfferingPhotos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const A: OfferingPhoto = { key: "uploads/offering-photos/a.png", src: "https://cdn.test/a.png" };
const B: OfferingPhoto = { key: "uploads/offering-photos/b.png", src: "https://cdn.test/b.png" };

function render(photos: OfferingPhoto[]) {
  act(() => root.render(createElement(OfferingPhotosField, { photos })));
}

const imgSrcs = () => [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
const submittedKeys = (call = submit.mock.calls.length - 1) =>
  (submit.mock.calls[call][0] as FormData).getAll("photoKey");

async function pick(...files: File[]) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: files });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  submit.mockReset();
  upload.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("OfferingPhotosField", () => {
  it("shows each saved photo from its server URL", () => {
    render([A, B]);
    expect(imgSrcs()).toEqual([A.src, B.src]);
    expect(container.textContent).toContain("2 of 20");
  });

  it("saves an uploaded photo by key and shows a placeholder, never a local file URL, until the server URL arrives", async () => {
    const createObjectURL = vi.fn(() => "blob:local");
    const original = URL.createObjectURL;
    URL.createObjectURL = createObjectURL;
    upload.mockResolvedValue(B.key);
    render([A]);

    await pick(new File(["x"], "b.png", { type: "image/png" }));

    expect(upload).toHaveBeenCalledWith("offering-photos", expect.any(File));
    expect(submittedKeys()).toEqual([A.key, B.key]);
    expect((submit.mock.calls[0][0] as FormData).get("intent")).toBe("set-photos");
    expect(imgSrcs()).toEqual([A.src]);
    expect(container.querySelector('[aria-label="Loading photo"]')).not.toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();

    render([A, B]);
    expect(imgSrcs()).toEqual([A.src, B.src]);
    expect(container.querySelector('[aria-label="Loading photo"]')).toBeNull();
    URL.createObjectURL = original;
  });

  it("removes a photo and saves the remaining keys", () => {
    render([A, B]);
    const remove = container.querySelectorAll<HTMLButtonElement>('button[aria-label="Remove photo"]')[0]!;
    act(() => remove.click());
    expect(submittedKeys()).toEqual([B.key]);
    expect(imgSrcs()).toEqual([B.src]);
  });

  it("uploads only up to the 20 photo limit and says so", async () => {
    const full = Array.from({ length: 19 }, (_, i) => ({ key: `uploads/offering-photos/${i}.png`, src: `https://cdn.test/${i}.png` }));
    upload.mockImplementation(async (_prefix: string, f: File) => `uploads/offering-photos/${f.name}`);
    render(full);

    await pick(new File(["x"], "x.png", { type: "image/png" }), new File(["y"], "y.png", { type: "image/png" }));

    expect(upload).toHaveBeenCalledTimes(1);
    expect(submittedKeys()).toHaveLength(20);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Up to 20 photos.");
  });

  it("shows the upload error and saves nothing when an upload fails", async () => {
    upload.mockRejectedValue(new Error("Image too large (max 10 MB)"));
    render([A]);

    await pick(new File(["x"], "big.png", { type: "image/png" }));

    expect(submit).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Image too large (max 10 MB)");
  });
});
