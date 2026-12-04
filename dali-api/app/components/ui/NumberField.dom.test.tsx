// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { NumberField } from "./NumberField";
import { blur, focus, mount, press, typeInto, unmount } from "./__tests__/dom";

afterEach(unmount);

const input = (c: HTMLElement) => c.querySelector("input")!;

describe("NumberField controlled", () => {
  it("rounds to whole numbers by default and commits on blur", () => {
    const onCommit = vi.fn();
    const el = input(mount(createElement(NumberField, { label: "W", value: 4, onCommit })));
    focus(el);
    typeInto(el, "7.6");
    blur(el);
    expect(onCommit).toHaveBeenCalledWith(8);
  });

  it("keeps decimals when the step is fractional", () => {
    const onCommit = vi.fn();
    const el = input(mount(createElement(NumberField, { label: "W", value: 1, step: 0.25, onCommit })));
    expect(el.getAttribute("inputmode")).toBe("decimal");
    focus(el);
    typeInto(el, "1.256");
    blur(el);
    expect(onCommit).toHaveBeenCalledWith(1.26);
  });

  it("honors explicit decimals and clamps to min and max", () => {
    const onCommit = vi.fn();
    const el = input(mount(createElement(NumberField, { label: "W", value: 1, decimals: 1, max: 5, onCommit })));
    focus(el);
    typeInto(el, "9.94");
    blur(el);
    expect(onCommit).toHaveBeenCalledWith(5);
  });

  it("reverts invalid input, does not commit unchanged, and Escape restores", () => {
    const onCommit = vi.fn();
    const el = input(mount(createElement(NumberField, { label: "W", value: 3, onCommit })));
    focus(el);
    typeInto(el, "abc");
    blur(el);
    expect(el.value).toBe("3");
    typeInto(el, "3");
    blur(el);
    expect(onCommit).not.toHaveBeenCalled();
    typeInto(el, "9");
    press(el, "Escape");
    expect(el.value).toBe("3");
  });

  it("uses the label as the aria-label, or ariaLabel alone with no visible label", () => {
    const a = mount(createElement(NumberField, { label: "W", value: 1, onCommit: () => {} }));
    expect(input(a).getAttribute("aria-label")).toBe("W");
    const b = mount(createElement(NumberField, { ariaLabel: "Width", value: 1, onCommit: () => {} }));
    expect(input(b).getAttribute("aria-label")).toBe("Width");
    expect(b.querySelector("span")).toBeNull();
  });
});

describe("NumberField form mode", () => {
  it("posts the value under name with required and id, no onCommit needed", () => {
    const c = mount(
      createElement("form", null, createElement(NumberField, { name: "amount", defaultValue: 2.5, step: 0.5, required: true, id: "amt", ariaLabel: "Amount" })),
    );
    const el = input(c);
    expect(el.id).toBe("amt");
    expect(el.required).toBe(true);
    expect(new FormData(c.querySelector("form")!).get("amount")).toBe("2.5");
    focus(el);
    typeInto(el, "4.26");
    blur(el);
    expect(new FormData(c.querySelector("form")!).get("amount")).toBe("4.3");
  });

  it("normalizes on Enter without blocking the submit", () => {
    const c = mount(createElement("form", null, createElement(NumberField, { name: "n", defaultValue: 1, ariaLabel: "N" })));
    const el = input(c);
    focus(el);
    typeInto(el, "6.4");
    const event = press(el, "Enter");
    expect(event.defaultPrevented).toBe(false);
    expect(el.value).toBe("6");
  });

  it("allows an empty value unless required", () => {
    const c = mount(createElement("form", null, createElement(NumberField, { name: "n", defaultValue: 1, ariaLabel: "N" })));
    const el = input(c);
    focus(el);
    typeInto(el, "");
    blur(el);
    expect(el.value).toBe("");
  });
});
