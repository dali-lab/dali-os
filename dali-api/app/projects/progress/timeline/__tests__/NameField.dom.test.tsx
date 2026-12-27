// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { NameField } from "../NameField";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = null;
  root = null;
});

function setup(onSubmit: (title: string) => Promise<boolean> = vi.fn(async () => true)) {
  const onClose = vi.fn();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<NameField label="New story" placeholder="Story name" onSubmit={onSubmit} onClose={onClose} />));
  const input = host.querySelector<HTMLInputElement>('[aria-label="New story"]')!;
  return { input, onSubmit, onClose };
}

function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function key(el: Element, k: string): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
}

it("does not add the name with the Enter that accepts a composed word", () => {
  const { input, onSubmit, onClose } = setup();
  type(input, "にほん");
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true }));
  });
  expect(onSubmit).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("NameField", () => {
  it("focuses itself and shows the placeholder", () => {
    const { input } = setup();
    expect(document.activeElement).toBe(input);
    expect(input.placeholder).toBe("Story name");
  });

  it("submits the trimmed name on Enter and clears for the next one", async () => {
    const { input, onSubmit } = setup();
    type(input, "  Filters  ");
    const ev = key(input, "Enter");
    expect(ev.defaultPrevented).toBe(true);
    await settle();
    expect(onSubmit).toHaveBeenCalledWith("Filters");
    expect(input.value).toBe("");
  });

  it("keeps the name when saving fails", async () => {
    const { input } = setup(vi.fn(async () => false));
    type(input, "Filters");
    key(input, "Enter");
    await settle();
    expect(input.value).toBe("Filters");
  });

  it("ignores Enter with a blank name and while a save is running", async () => {
    let finish: (ok: boolean) => void = () => {};
    const onSubmit = vi.fn(() => new Promise<boolean>((r) => (finish = r)));
    const { input } = setup(onSubmit);
    type(input, "   ");
    key(input, "Enter");
    expect(onSubmit).not.toHaveBeenCalled();
    type(input, "Filters");
    key(input, "Enter");
    expect(input.readOnly).toBe(true);
    key(input, "Enter");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => finish(true));
    expect(input.readOnly).toBe(false);
  });

  it("closes on Escape and marks the key handled", () => {
    const { input, onClose } = setup();
    type(input, "Half typed");
    const ev = key(input, "Escape");
    expect(ev.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on blur only when empty", () => {
    const { input, onClose } = setup();
    type(input, "Keep me");
    act(() => input.blur());
    expect(onClose).not.toHaveBeenCalled();
    act(() => input.focus());
    type(input, "");
    act(() => input.blur());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
