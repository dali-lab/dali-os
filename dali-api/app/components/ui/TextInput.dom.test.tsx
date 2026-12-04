// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, createRef } from "react";
import { TextInput } from "./TextInput";
import { TextArea } from "./TextArea";
import { mount, typeInto, unmount } from "./__tests__/dom";

afterEach(unmount);

const input = (c: HTMLElement) => c.querySelector("input")!;
const area = (c: HTMLElement) => c.querySelector("textarea")!;

describe("TextInput", () => {
  it("renders a text field with the field surface by default", () => {
    const el = input(mount(createElement(TextInput)));
    expect(el.type).toBe("text");
    expect(el.className).toContain("bg-os-well");
    expect(el.className).toContain("border-os-container");
  });

  it("bare drops the surface and border", () => {
    const el = input(mount(createElement(TextInput, { variant: "bare" })));
    expect(el.className).toContain("bg-transparent");
    expect(el.className).not.toContain("bg-os-well");
    expect(el.className).not.toContain("border-os-container");
  });

  it("guest tone swaps the surface and focus colour", () => {
    const el = input(mount(createElement(TextInput, { tone: "guest" })));
    expect(el.className).toContain("bg-guest-bg");
    expect(el.className).toContain("focus:border-guest-pick");
    expect(el.className).not.toContain("bg-os-well");
    expect(area(mount(createElement(TextArea, { tone: "guest" }))).className).toContain("bg-guest-bg");
  });

  it("sizes the field", () => {
    expect(input(mount(createElement(TextInput, { size: "sm" }))).className).toContain("py-1.5");
    expect(input(mount(createElement(TextInput, { size: "lg" }))).className).toContain("h-11");
  });

  it("marks invalid with aria-invalid and the destructive border", () => {
    const el = input(mount(createElement(TextInput, { invalid: true })));
    expect(el.getAttribute("aria-invalid")).toBe("true");
    expect(el.className).toContain("border-destructive");
    expect(input(mount(createElement(TextInput))).hasAttribute("aria-invalid")).toBe(false);
  });

  it("right-aligns with tabular numbers and applies mono", () => {
    const el = input(mount(createElement(TextInput, { align: "right", mono: true })));
    expect(el.className).toContain("text-right");
    expect(el.className).toContain("tabular-nums");
    expect(el.className).toContain("font-mono");
  });

  it("forwards the ref and native attributes, and appends className", () => {
    const ref = createRef<HTMLInputElement>();
    const el = input(
      mount(
        createElement(TextInput, {
          ref,
          id: "x",
          name: "n",
          readOnly: true,
          autoComplete: "off",
          spellCheck: false,
          inputMode: "numeric",
          min: 1,
          max: 9,
          step: 2,
          "aria-label": "Amount",
          className: "extra",
        }),
      ),
    );
    expect(ref.current).toBe(el);
    expect(el.id).toBe("x");
    expect(el.name).toBe("n");
    expect(el.readOnly).toBe(true);
    expect(el.getAttribute("autocomplete")).toBe("off");
    expect(el.getAttribute("inputmode")).toBe("numeric");
    expect(el.getAttribute("min")).toBe("1");
    expect(el.getAttribute("max")).toBe("9");
    expect(el.getAttribute("step")).toBe("2");
    expect(el.getAttribute("aria-label")).toBe("Amount");
    expect(el.className).toContain("extra");
  });

  it("fires native change events and supports defaultValue", () => {
    const onChange = vi.fn();
    const el = input(mount(createElement(TextInput, { defaultValue: "a", onChange })));
    expect(el.value).toBe("a");
    typeInto(el, "ab");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe("ab");
  });
});

describe("TextArea", () => {
  it("has the field surface, 76px floor and vertical resize", () => {
    const el = area(mount(createElement(TextArea)));
    expect(el.className).toContain("bg-os-well");
    expect(el.className).toContain("min-h-[76px]");
    expect(el.className).toContain("resize-y");
    expect(el.rows).toBe(3);
  });

  it("supports resize modes and rows", () => {
    const el = area(mount(createElement(TextArea, { resize: "none", rows: 5 })));
    expect(el.className).toContain("resize-none");
    expect(el.rows).toBe(5);
  });

  it("bare has no surface and does not resize", () => {
    const el = area(mount(createElement(TextArea, { variant: "bare" })));
    expect(el.className).toContain("bg-transparent");
    expect(el.className).toContain("resize-none");
    expect(el.className).not.toContain("min-h-[76px]");
  });

  it("autosize grows with the content and caps at maxRows", () => {
    const el = area(mount(createElement(TextArea, { autosize: true, maxRows: 4, rows: 1, defaultValue: "" })));
    expect(el.className).toContain("field-sizing:content");
    expect(el.style.maxHeight).toContain("4lh");
    expect(el.style.minHeight).toContain("1lh");
    expect(el.className).toContain("overflow-y-auto");
  });

  it("autosize falls back to scrollHeight when field-sizing is unsupported", () => {
    const spy = vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockReturnValue(88);
    const el = area(mount(createElement(TextArea, { autosize: true, value: "x", onChange: () => {} })));
    expect(el.style.height).toBe("88px");
    spy.mockRestore();
  });

  it("forwards the ref, marks invalid and passes attributes", () => {
    const ref = createRef<HTMLTextAreaElement>();
    const el = area(mount(createElement(TextArea, { ref, invalid: true, maxLength: 20, "aria-label": "Note", className: "extra" })));
    expect(ref.current).toBe(el);
    expect(el.getAttribute("aria-invalid")).toBe("true");
    expect(el.maxLength).toBe(20);
    expect(el.className).toContain("extra");
  });
});
