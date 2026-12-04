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
});
