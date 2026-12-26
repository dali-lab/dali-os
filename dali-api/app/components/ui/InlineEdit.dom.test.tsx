// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { InlineEdit } from "./InlineEdit";
import { blur, focus, mount, press, rerender, typeInto, unmount } from "./__tests__/dom";

afterEach(unmount);

function setup(props: Partial<Parameters<typeof InlineEdit>[0]> = {}) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  const node = (extra: Partial<Parameters<typeof InlineEdit>[0]> = {}) =>
    createElement(InlineEdit, { value: "Title", onSave, onCancel, ariaLabel: "Title", ...props, ...extra });
  const el = mount(node()).querySelector("input")!;
  return { el, onSave, onCancel, node };
}

describe("InlineEdit", () => {
  it("saves the trimmed draft on Enter, once", () => {
    const { el, onSave } = setup();
    focus(el);
    typeInto(el, "  New  ");
    press(el, "Enter");
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("New");
  });

  it("saves on blur", () => {
    const { el, onSave } = setup();
    focus(el);
    typeInto(el, "Other");
    blur(el);
    expect(onSave).toHaveBeenCalledWith("Other");
  });

  it("Escape restores the old value, calls onCancel and does not save", () => {
    const { el, onSave, onCancel } = setup();
    focus(el);
    typeInto(el, "Other");
    press(el, "Escape");
    expect(el.value).toBe("Title");
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not save an unchanged value", () => {
    const { el, onSave } = setup();
    focus(el);
    typeInto(el, "Title ");
    blur(el);
    expect(onSave).not.toHaveBeenCalled();
    expect(el.value).toBe("Title");
  });

  it("reverts an empty value unless allowEmpty", () => {
    const first = setup();
    focus(first.el);
    typeInto(first.el, "  ");
    blur(first.el);
    expect(first.onSave).not.toHaveBeenCalled();
    expect(first.el.value).toBe("Title");
    unmount();
    const second = setup({ allowEmpty: true });
    focus(second.el);
    typeInto(second.el, "");
    blur(second.el);
    expect(second.onSave).toHaveBeenCalledWith("");
  });

  it("follows a changed value prop", () => {
    const { el, node } = setup();
    rerender(node({ value: "Renamed" }));
    expect(el.value).toBe("Renamed");
  });

  it("passes label, placeholder, maxLength and autoFocus through, and selects on focus", () => {
    const { el } = setup({ placeholder: "Untitled", maxLength: 50, autoFocus: true, selectOnFocus: true });
    expect(el.getAttribute("aria-label")).toBe("Title");
    expect(el.placeholder).toBe("Untitled");
    expect(el.maxLength).toBe(50);
    expect(document.activeElement).toBe(el);
    const select = vi.spyOn(el, "select");
    blur(el);
    focus(el);
    expect(select).toHaveBeenCalled();
  });

  it("fit sizes the field to its text", () => {
    const { el } = setup({ fit: true, value: "A much longer title" });
    expect(el.size).toBe(19);
  });

  it("takes the small field's height on request", () => {
    const usual = setup({ variant: "quiet" }).el.className;
    unmount();
    expect(setup({ variant: "quiet", size: "sm" }).el.className).not.toBe(usual);
  });

  it("passes id to the input", () => {
    expect(setup({ id: "title-field" }).el.id).toBe("title-field");
  });

  it("is bare by default and quiet on request", () => {
    expect(setup().el.className).toContain("os-input--bare");
    unmount();
    expect(setup({ variant: "quiet" }).el.className).toContain("os-input--quiet");
  });

  it("reports when the field settles, after a save, a cancel or an unchanged blur", () => {
    const onSettled = vi.fn();
    const { el } = setup({ onSettled });
    focus(el);
    typeInto(el, "Other");
    press(el, "Enter");
    expect(onSettled).toHaveBeenCalledTimes(1);
    focus(el);
    press(el, "Escape");
    expect(onSettled).toHaveBeenCalledTimes(2);
    focus(el);
    blur(el);
    expect(onSettled).toHaveBeenCalledTimes(3);
  });
});

describe("InlineEdit multiline", () => {
  function setupMulti() {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    const root = mount(createElement(InlineEdit, { value: "Title", onSave, onCancel, ariaLabel: "Title", multiline: true }));
    return { el: root.querySelector("textarea")!, onSave, onCancel, root };
  }

  it("renders a growing text area instead of an input", () => {
    const { el, root } = setupMulti();
    expect(el).not.toBeNull();
    expect(root.querySelector("input")).toBeNull();
    expect(el.rows).toBe(1);
  });

  it("saves on Enter without adding a line", () => {
    const { el, onSave } = setupMulti();
    focus(el);
    typeInto(el, "A much longer title");
    const event = press(el, "Enter");
    expect(event.defaultPrevented).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("A much longer title");
  });

  it("turns pasted line breaks into spaces", () => {
    const { el, onSave } = setupMulti();
    focus(el);
    typeInto(el, "Line one\nline two");
    blur(el);
    expect(onSave).toHaveBeenCalledWith("Line one line two");
  });

  it("restores the old value on Escape", () => {
    const { el, onSave, onCancel } = setupMulti();
    focus(el);
    typeInto(el, "Changed");
    press(el, "Escape");
    expect(onSave).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(el.value).toBe("Title");
  });
});

it("Enter that accepts a word from an input method doesn't save", () => {
  const { el, onSave } = setup();
  focus(el);
  typeInto(el, "Name");
  act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })));
  expect(onSave).not.toHaveBeenCalled();
  press(el, "Enter");
  expect(onSave).toHaveBeenCalledWith("Name");
});
