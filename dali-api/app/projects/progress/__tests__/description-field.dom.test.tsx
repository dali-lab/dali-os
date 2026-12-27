// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DescriptionField } from "../DescriptionField";

const upload = vi.fn();
const toast = { error: vi.fn(), info: vi.fn() };
vi.mock("~/components/doc/upload", () => ({
  uploadEditorImage: (file: File) => upload(file),
  uploadErrorMessage: (e: Error) => e.message,
}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = "/api/upload/raw?key=uploads%2Fdoc-images%2Fa.png";
const committed = vi.fn();
const uploading = vi.fn();
let root: Root;
let host: HTMLDivElement;
let value = "";

function Harness({ initial, disabled }: { initial: string; disabled?: boolean }) {
  const [state, setState] = useState(initial);
  value = state;
  return (
    <DescriptionField
      ariaLabel="Description"
      value={state}
      disabled={disabled}
      onChange={setState}
      onImagesChange={committed}
      onUploadingChange={uploading}
    />
  );
}

async function mount(initial = "", disabled = false) {
  await act(async () => root.render(<Harness initial={initial} disabled={disabled} />));
}

async function drop(files: File[]) {
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { types: ["Files"], files } });
  await act(async () => {
    host.querySelector("[data-testid=description-drop]")!.dispatchEvent(event);
  });
  return event;
}

const png = () => new File(["x"], "shot.png", { type: "image/png" });

beforeEach(() => {
  vi.clearAllMocks();
  upload.mockResolvedValue(SRC);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("DescriptionField", () => {
  it("uploads a dropped image, keeps the text and shows a thumbnail instead of the link", async () => {
    await mount("Notes");
    const event = await drop([png()]);
    expect(event.defaultPrevented).toBe(true);
    expect(value).toBe(`Notes\n\n![shot.png](${SRC})`);
    expect(committed).toHaveBeenCalledWith(value);
    expect(host.querySelector("textarea")!.value).toBe("Notes");
    expect(host.querySelector("img")!.getAttribute("src")).toBe(SRC);
  });

  it("reports uploading until the image arrives", async () => {
    let finish!: (src: string) => void;
    upload.mockReturnValue(new Promise<string>((r) => (finish = r)));
    await mount();
    await drop([png()]);
    expect(uploading).toHaveBeenLastCalledWith(true);
    expect(host.textContent).toContain("Uploading image");
    await act(async () => finish(SRC));
    expect(uploading).toHaveBeenLastCalledWith(false);
  });

  it("rejects other files", async () => {
    await mount("Notes");
    await drop([new File(["x"], "a.pdf", { type: "application/pdf" })]);
    expect(upload).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Only images can be added to a description.");
    expect(value).toBe("Notes");
  });

  it("shows the reason when an upload fails", async () => {
    upload.mockRejectedValue(new Error("Too large"));
    await mount("Notes");
    await drop([png()]);
    expect(toast.error).toHaveBeenCalledWith("Too large");
    expect(value).toBe("Notes");
    expect(uploading).toHaveBeenLastCalledWith(false);
  });

  it("removes an image", async () => {
    await mount(`Notes\n\n![shot.png](${SRC})`);
    await act(async () => host.querySelector<HTMLButtonElement>("[aria-label='Remove shot.png']")!.click());
    expect(value).toBe("Notes");
    expect(committed).toHaveBeenCalledWith("Notes");
  });

  it("ignores drops when disabled", async () => {
    await mount("Notes", true);
    const event = await drop([png()]);
    expect(event.defaultPrevented).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });
});
