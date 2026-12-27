// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { Radio } from "./Radio";
import { click, mount, unmount } from "./__tests__/dom";

afterEach(unmount);

describe("Radio", () => {
  it("keeps the label and description layout", () => {
    const c = mount(createElement(Radio, { name: "a", value: "1", label: "One", description: "First" }));
    expect(c.querySelectorAll("label")).toHaveLength(1);
    expect(c.textContent).toContain("One");
    expect(c.textContent).toContain("First");
  });

  it("makes the whole row one label when given children, without nesting labels", () => {
    const onChange = vi.fn();
    const c = mount(
      createElement(Radio, { name: "q", value: "x", onChange, className: "row-class" }, createElement("span", { "data-testid": "text" }, "Answer"), createElement("svg")),
    );
    const labels = c.querySelectorAll("label");
    expect(labels).toHaveLength(1);
    expect(labels[0].className).toContain("row-class");
    expect(labels[0].className).toContain("flex");
    expect(labels[0].contains(c.querySelector("[data-testid=text]"))).toBe(true);
    expect(labels[0].querySelector("label")).toBeNull();
    click(c.querySelector("[data-testid=text]")!);
    expect(onChange).toHaveBeenCalled();
  });

  it("leaves disabled styling to the caller in row mode", () => {
    const c = mount(createElement(Radio, { name: "q", value: "x", disabled: true, className: "cursor-default" }, "Answer"));
    const label = c.querySelector("label")!;
    expect(label.className).not.toContain("cursor-not-allowed");
    expect(label.querySelector("input")!.disabled).toBe(true);
  });
});
