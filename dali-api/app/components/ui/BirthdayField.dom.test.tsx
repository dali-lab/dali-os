// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BirthdayField } from "./BirthdayField";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
function mount(ui: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(ui));
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const input = () => container.querySelector<HTMLInputElement>("input[aria-label]")!;
const hidden = () => container.querySelector<HTMLInputElement>("input[type=hidden]");

function type(value: string) {
  const el = input();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("BirthdayField", () => {
  it("is one numeric input that browsers can autofill", () => {
    mount(createElement(BirthdayField, {}));
    const el = input();
    expect(container.querySelectorAll("input:not([type=hidden])")).toHaveLength(1);
    expect(el.getAttribute("autocomplete")).toBe("bday");
    expect(el.getAttribute("inputmode")).toBe("numeric");
    expect(el.placeholder).toBe("MM/DD/YYYY");
  });

  it("masks typed digits and reports the ISO date once complete", () => {
    const onChange = vi.fn();
    mount(createElement(BirthdayField, { onChange }));
    type("0411");
    expect(input().value).toBe("04/11");
    expect(onChange).toHaveBeenLastCalledWith("");
    type("04/112003");
    expect(input().value).toBe("04/11/2003");
    expect(onChange).toHaveBeenLastCalledWith("2003-04-11");
    expect(container.textContent).toContain("April 11, 2003");
  });

  it("accepts a pasted date with one-digit parts", () => {
    const onChange = vi.fn();
    mount(createElement(BirthdayField, { onChange }));
    type("4/1/2003");
    expect(input().value).toBe("04/01/2003");
    expect(onChange).toHaveBeenLastCalledWith("2003-04-01");
  });

  it("flags a complete but impossible date and reports no value", () => {
    const onChange = vi.fn();
    mount(createElement(BirthdayField, { onChange }));
    type("02302003");
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector("[role=alert]")?.textContent).toBe("Not a valid date.");
    expect(onChange).toHaveBeenLastCalledWith("");
  });

  it("accepts Feb 29 in a leap year and flags it otherwise", () => {
    const onChange = vi.fn();
    mount(createElement(BirthdayField, { onChange }));
    type("02292004");
    expect(onChange).toHaveBeenLastCalledWith("2004-02-29");
    expect(input().getAttribute("aria-invalid")).toBeNull();
    type("02292003");
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(input().getAttribute("aria-invalid")).toBe("true");
  });

  it("posts the ISO date through a hidden input when named", () => {
    mount(createElement(BirthdayField, { name: "birthday", defaultValue: "2001-06-05" }));
    expect(input().value).toBe("06/05/2001");
    expect(hidden()?.name).toBe("birthday");
    expect(hidden()?.value).toBe("2001-06-05");
    type("0607");
    expect(hidden()?.value).toBe("");
  });

  it("blocks a form submit while the date is partial or impossible, so a saved birthday isn't cleared", () => {
    mount(createElement("form", null, createElement(BirthdayField, { name: "birthday", defaultValue: "2001-06-05" })));
    const form = () => container.querySelector("form")!;
    expect(form().checkValidity()).toBe(true);
    type("0607");
    expect(form().checkValidity()).toBe(false);
    expect(input().validationMessage).toBe("A full date is needed, as MM/DD/YYYY.");
    type("02302001");
    expect(form().checkValidity()).toBe(false);
    type("06072001");
    expect(form().checkValidity()).toBe(true);
    type("");
    expect(form().checkValidity()).toBe(true);
    expect(hidden()?.value).toBe("");
  });

  it("renders no hidden input without a name", () => {
    mount(createElement(BirthdayField, {}));
    expect(hidden()).toBeNull();
  });

  it("follows a controlled value set from outside", () => {
    let set: (v: string) => void = () => {};
    function Harness() {
      const [v, setV] = useState("2001-06-05");
      set = setV;
      return createElement(BirthdayField, { value: v, onChange: setV });
    }
    mount(createElement(Harness));
    expect(input().value).toBe("06/05/2001");
    act(() => set("1999-12-31"));
    expect(input().value).toBe("12/31/1999");
  });
});

describe("editing one part of a full date", () => {
  function typeAt(value: string, caret: number) {
    const el = input();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
      el.setSelectionRange(caret, caret);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it.each([
    ["month", ["1/04/2001", 1], ["12/04/2001", 2], "2001-12-04"],
    ["day", ["07/1/2001", 4], ["07/15/2001", 5], "2001-07-15"],
  ] as const)("keeps both digits of a new %s", (_part, first, second, iso) => {
    const onChange = vi.fn();
    mount(createElement(BirthdayField, { value: "2001-07-04", onChange }));
    typeAt(first[0], first[1]);
    expect(input().value).toBe(first[0]);
    typeAt(second[0], second[1]);
    expect(input().value).toBe(second[0]);
    expect(onChange).toHaveBeenLastCalledWith(iso);
  });

  it("pads the date once the field is left", () => {
    mount(createElement(BirthdayField, { defaultValue: "2001-07-04", name: "birthday" }));
    act(() => input().focus());
    typeAt("1/04/2001", 1);
    act(() => input().blur());
    expect(input().value).toBe("01/04/2001");
  });
});
