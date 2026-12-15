// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { CodeInput } from "./CodeInput";
import { mount, paste, press, typeInto, unmount } from "./__tests__/dom";

afterEach(unmount);

const boxes = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLInputElement>("input[aria-label^='Digit']"));

describe("CodeInput", () => {
  it("renders length boxes with one-time-code autofill on the first", () => {
    const c = mount(createElement(CodeInput, { length: 4 }));
    expect(boxes(c)).toHaveLength(4);
    expect(boxes(c)[0].getAttribute("autocomplete")).toBe("one-time-code");
    expect(boxes(c)[1].getAttribute("autocomplete")).toBe("off");
  });

  it("types digits, advances focus and posts the joined code under name", () => {
    const c = mount(createElement("form", null, createElement(CodeInput, { name: "otp", autoFocus: true })));
    expect(document.activeElement).toBe(boxes(c)[0]);
    typeInto(boxes(c)[0], "1");
    typeInto(boxes(c)[1], "2");
    expect(document.activeElement).toBe(boxes(c)[2]);
    expect(new FormData(c.querySelector("form")!).get("otp")).toBe("12");
  });

  it("ignores non-digits", () => {
    const onChange = vi.fn();
    const c = mount(createElement(CodeInput, { onChange }));
    typeInto(boxes(c)[0], "a");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("fills the row from a paste and reports completion once", () => {
    const onChange = vi.fn();
    const onComplete = vi.fn();
    const c = mount(createElement(CodeInput, { onChange, onComplete }));
    paste(boxes(c)[3], "12-34 56 78");
    expect(onChange).toHaveBeenLastCalledWith("123456");
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("123456");
    expect(boxes(c).map((b) => b.value).join("")).toBe("123456");
  });

  it("takes a multi-digit autofill change as the whole code", () => {
    const onComplete = vi.fn();
    const c = mount(createElement(CodeInput, { onComplete, length: 4 }));
    typeInto(boxes(c)[0], "9876");
    expect(onComplete).toHaveBeenCalledWith("9876");
  });

  it("Backspace removes the digit and moves back; arrows move focus", () => {
    const c = mount(createElement(CodeInput, {}));
    typeInto(boxes(c)[0], "1");
    typeInto(boxes(c)[1], "2");
    boxes(c)[2].focus();
    press(boxes(c)[2], "Backspace");
    expect(boxes(c).map((b) => b.value).join("")).toBe("1");
    expect(document.activeElement).toBe(boxes(c)[1]);
    press(boxes(c)[1], "ArrowLeft");
    expect(document.activeElement).toBe(boxes(c)[0]);
    press(boxes(c)[0], "ArrowRight");
    expect(document.activeElement).toBe(boxes(c)[1]);
  });

  it("is controlled when value is given", () => {
    const onChange = vi.fn();
    const c = mount(createElement(CodeInput, { value: "12", onChange }));
    expect(boxes(c).map((b) => b.value).join("")).toBe("12");
    typeInto(boxes(c)[2], "3");
    expect(onChange).toHaveBeenCalledWith("123");
    expect(boxes(c).map((b) => b.value).join("")).toBe("12");
  });

  it("marks invalid and disables every box", () => {
    const c = mount(createElement(CodeInput, { invalid: true, disabled: true }));
    expect(boxes(c).every((b) => b.getAttribute("aria-invalid") === "true" && b.disabled)).toBe(true);
  });

  it("submits the form when complete if asked", () => {
    const submit = vi.fn();
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => cb());
    const c = mount(createElement("form", null, createElement(CodeInput, { name: "code", submitOnComplete: true, length: 3 })));
    c.querySelector("form")!.requestSubmit = submit;
    paste(boxes(c)[0], "123");
    expect(submit).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("keeps the sign-in and booking looks distinct", () => {
    const auth = mount(createElement(CodeInput, {}));
    expect(boxes(auth)[0].className).toContain("h-12");
    expect(boxes(auth)[0].className).toContain("bg-os-well");
    expect(boxes(auth)[0].style.animationDelay).toBe("80ms");
    const guest = mount(createElement(CodeInput, { tone: "guest" }));
    expect(boxes(guest)[0].className).toContain("h-[52px]");
    expect(boxes(guest)[0].className).toContain("bg-guest-bg");
    expect(boxes(guest)[0].style.animationDelay).toBe("");
  });
});
