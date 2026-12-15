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
  it("renders a text field with the field variant at md by default", () => {
    const el = input(mount(createElement(TextInput)));
    expect(el.type).toBe("text");
    expect(el.className.split(" ")).toEqual(expect.arrayContaining(["os-input", "os-input--field", "os-input--md"]));
  });

  it("emits class names only, so caller utilities are not fighting utility strings", () => {
    const el = input(mount(createElement(TextInput, { className: "w-24 border-os-amber" })));
    expect(el.className).toBe("os-input os-input--field os-input--md w-24 border-os-amber");
    for (const token of ["w-full", "bg-os-well", "border-os-container", "rounded-lg", "text-inherit"]) {
      expect(el.className.split(" ")).not.toContain(token);
    }
  });

  it("bare drops the surface and the size", () => {
    const el = input(mount(createElement(TextInput, { variant: "bare" })));
    expect(el.className).toBe("os-input os-input--bare");
  });

  it("quiet keeps the size and swaps the variant", () => {
    const el = input(mount(createElement(TextInput, { variant: "quiet", size: "sm" })));
    expect(el.className).toBe("os-input os-input--quiet os-input--sm");
    expect(area(mount(createElement(TextArea, { variant: "quiet" }))).className).toContain("os-input--quiet");
  });

  it("guest and auth tones add their modifier", () => {
    expect(input(mount(createElement(TextInput, { tone: "guest" }))).className).toContain("os-input--guest");
    expect(area(mount(createElement(TextArea, { tone: "guest" }))).className).toContain("os-input--guest");
    const auth = input(mount(createElement(TextInput, { tone: "auth" })));
    expect(auth.className).toContain("os-input--auth");
    expect(auth.className).not.toContain("os-input--md");
  });

  it("sizes the field", () => {
    expect(input(mount(createElement(TextInput, { size: "sm" }))).className).toContain("os-input--sm");
    expect(input(mount(createElement(TextInput, { size: "lg" }))).className).toContain("os-input--lg");
  });

  it("marks invalid with aria-invalid, which the stylesheet colours", () => {
    const el = input(mount(createElement(TextInput, { invalid: true })));
    expect(el.getAttribute("aria-invalid")).toBe("true");
    expect(input(mount(createElement(TextInput))).hasAttribute("aria-invalid")).toBe(false);
  });

  it("right-aligns with tabular numbers and applies mono", () => {
    const el = input(mount(createElement(TextInput, { align: "right", mono: true })));
    expect(el.className).toContain("os-input--right");
    expect(el.className).toContain("os-input--mono");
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
  it("has the field variant, the 76px floor and vertical resize", () => {
    const el = area(mount(createElement(TextArea)));
    expect(el.className).toContain("os-input--field");
    expect(el.className).toContain("os-input--area");
    expect(el.className).toContain("os-input--resize-y");
    expect(el.rows).toBe(3);
  });

  it("supports resize modes and rows", () => {
    const el = area(mount(createElement(TextArea, { resize: "none", rows: 5 })));
    expect(el.className).toContain("os-input--resize-none");
    expect(area(mount(createElement(TextArea, { resize: "both" }))).className).toContain("os-input--resize-both");
    expect(el.rows).toBe(5);
  });

  it("bare has no surface, no floor and does not resize", () => {
    const el = area(mount(createElement(TextArea, { variant: "bare" })));
    expect(el.className).toContain("os-input--bare");
    expect(el.className).toContain("os-input--resize-none");
    expect(el.className).not.toContain("os-input--area");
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
