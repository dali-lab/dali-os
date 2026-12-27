// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AddReceiptTile } from "../AddReceiptTile";
import { ReceiptUploadError } from "../receipt-upload";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(props: Parameters<typeof AddReceiptTile>[0]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(AddReceiptTile, props)));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const pick = async (files: File[]) => {
  const input = container.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
};

describe("AddReceiptTile", () => {
  it("uploads the picked files and hands back their keys", async () => {
    const file = new File(["x"], "slip.jpg", { type: "image/jpeg" });
    const prepare = vi.fn(async (f: File[]) => f);
    const upload = vi.fn(async () => ["uploads/expense-receipts/u/a"]);
    const onKeys = vi.fn();
    mount({ onKeys, prepare, upload });
    await pick([file]);
    expect(prepare).toHaveBeenCalledWith([file]);
    expect(upload).toHaveBeenCalledWith([file]);
    expect(onKeys).toHaveBeenCalledWith(["uploads/expense-receipts/u/a"]);
  });

  it("shows why an upload was refused and sends nothing", async () => {
    const onKeys = vi.fn();
    mount({ onKeys, prepare: vi.fn(async () => Promise.reject(new ReceiptUploadError("slip.txt isn't a receipt type."))), upload: vi.fn() });
    await pick([new File(["x"], "slip.txt", { type: "text/plain" })]);
    expect(container.querySelector("[role=alert]")?.textContent).toBe("slip.txt isn't a receipt type.");
    expect(onKeys).not.toHaveBeenCalled();
  });

  it("does nothing when the picker closes empty", async () => {
    const prepare = vi.fn();
    mount({ onKeys: vi.fn(), prepare, upload: vi.fn() });
    await pick([]);
    expect(prepare).not.toHaveBeenCalled();
  });
});
