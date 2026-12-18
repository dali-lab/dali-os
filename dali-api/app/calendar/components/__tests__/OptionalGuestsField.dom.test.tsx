// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { OptionalGuestsField, OPTIONAL_GUESTS_HINT } from "~/calendar/components/OptionalGuestsField";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

function render(props: Parameters<typeof OptionalGuestsField>[0]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(OptionalGuestsField, props)));
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

const guests = [
  { id: "maya", name: "Maya Chen" },
  { id: "noor", name: "Noor Bakr" },
];

describe("OptionalGuestsField", () => {
  it("shows a switch per guest, on for optional ones, with the rule line", () => {
    render({ guests, optionalIds: ["noor"], onChange: vi.fn() });
    const maya = host!.querySelector<HTMLInputElement>('[aria-label="Maya Chen is optional"]')!;
    const noor = host!.querySelector<HTMLInputElement>('[aria-label="Noor Bakr is optional"]')!;
    expect(maya.checked).toBe(false);
    expect(noor.checked).toBe(true);
    expect(host!.textContent).toContain("1 optional");
    expect(host!.textContent).toContain(OPTIONAL_GUESTS_HINT);
  });

  it("turns Optional on and off", () => {
    const onChange = vi.fn();
    render({ guests, optionalIds: ["noor"], onChange });
    act(() => host!.querySelector<HTMLInputElement>('[aria-label="Maya Chen is optional"]')!.click());
    expect(onChange).toHaveBeenLastCalledWith(["noor", "maya"]);
    act(() => host!.querySelector<HTMLInputElement>('[aria-label="Noor Bakr is optional"]')!.click());
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("renders nothing without guests", () => {
    render({ guests: [], optionalIds: [], onChange: vi.fn() });
    expect(host!.innerHTML).toBe("");
  });
});
