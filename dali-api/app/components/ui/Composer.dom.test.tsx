// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, createRef } from "react";
import { Composer } from "./Composer";
import { mount, press, typeInto, unmount } from "./__tests__/dom";

afterEach(unmount);

function setup(props: Record<string, unknown> = {}) {
  const onSubmit = vi.fn();
  const onChange = vi.fn();
  const el = mount(createElement(Composer, { value: "hello", onChange, onSubmit, ariaLabel: "Message", ...props })).querySelector("textarea")!;
  return { el, onSubmit, onChange };
}

describe("Composer", () => {
  it("submits the value on Enter and prevents the newline", () => {
    const { el, onSubmit } = setup();
    expect(press(el, "Enter").defaultPrevented).toBe(true);
    expect(onSubmit).toHaveBeenCalledWith("hello");
  });

  it("Shift+Enter adds a line instead of submitting", () => {
    const { el, onSubmit } = setup();
    expect(press(el, "Enter", { shiftKey: true }).defaultPrevented).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("ignores Enter while an IME is composing", () => {
    const { el, onSubmit } = setup();
    press(el, "Enter", { isComposing: true });
    press(el, "Enter", { keyCode: 229 });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("does not submit while disabled or submitting", () => {
    const disabled = setup({ disabled: true });
    press(disabled.el, "Enter");
    expect(disabled.onSubmit).not.toHaveBeenCalled();
    const busy = setup({ submitting: true });
    press(busy.el, "Enter");
    expect(busy.onSubmit).not.toHaveBeenCalled();
  });

  it("empty value does not submit", () => {
    const { el, onSubmit } = setup({ value: "   " });
    press(el, "Enter");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("mod-enter mode submits only on Cmd or Ctrl+Enter", () => {
    const { el, onSubmit } = setup({ submitKey: "mod-enter" });
    press(el, "Enter");
    expect(onSubmit).not.toHaveBeenCalled();
    press(el, "Enter", { metaKey: true });
    press(el, "Enter", { ctrlKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("reports typing as a string, forwards the ref and renders the trailing slot", () => {
    const ref = createRef<HTMLTextAreaElement>();
    const { el, onChange } = setup({ ref, trailing: createElement("button", { type: "button" }, "Send"), maxRows: 4, maxLength: 10 });
    typeInto(el, "hi");
    expect(onChange).toHaveBeenCalledWith("hi");
    expect(ref.current).toBe(el);
    expect(document.body.textContent).toContain("Send");
    expect(el.style.maxHeight).toContain("4lh");
    expect(el.maxLength).toBe(10);
    expect(el.getAttribute("aria-label")).toBe("Message");
  });

  it("takes a name and posts uncontrolled text through the form on Enter", () => {
    const requestSubmit = vi.fn();
    const original = HTMLFormElement.prototype.requestSubmit;
    HTMLFormElement.prototype.requestSubmit = requestSubmit;
    try {
      const el = mount(
        createElement("form", null, createElement(Composer, { name: "body", defaultValue: "hi there", ariaLabel: "Message" })),
      ).querySelector("textarea")!;
      expect(el.name).toBe("body");
      expect(el.value).toBe("hi there");
      expect(press(el, "Enter").defaultPrevented).toBe(true);
      expect(requestSubmit).toHaveBeenCalledTimes(1);
      press(el, "Enter", { shiftKey: true });
      expect(requestSubmit).toHaveBeenCalledTimes(1);
    } finally {
      HTMLFormElement.prototype.requestSubmit = original;
    }
  });

  it("does not request a submit when the uncontrolled text is empty, disabled or composing", () => {
    const requestSubmit = vi.fn();
    const original = HTMLFormElement.prototype.requestSubmit;
    HTMLFormElement.prototype.requestSubmit = requestSubmit;
    try {
      const empty = mount(createElement("form", null, createElement(Composer, { name: "body", defaultValue: "  ", ariaLabel: "A" }))).querySelector("textarea")!;
      press(empty, "Enter");
      const disabled = mount(createElement("form", null, createElement(Composer, { name: "body", defaultValue: "x", disabled: true, ariaLabel: "B" }))).querySelector("textarea")!;
      press(disabled, "Enter");
      const ime = mount(createElement("form", null, createElement(Composer, { name: "body", defaultValue: "x", ariaLabel: "C" }))).querySelector("textarea")!;
      press(ime, "Enter", { isComposing: true });
      expect(requestSubmit).not.toHaveBeenCalled();
    } finally {
      HTMLFormElement.prototype.requestSubmit = original;
    }
  });
});
