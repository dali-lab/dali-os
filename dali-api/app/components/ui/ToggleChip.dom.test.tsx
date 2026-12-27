// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { ToggleChip, ToggleChipGroup } from "./ToggleChip";
import { click, mount, unmount } from "./__tests__/dom";

afterEach(unmount);

const options = [
  { value: "0", label: "S", title: "Sunday" },
  { value: "1", label: "M", title: "Monday" },
  { value: "2", label: "T", title: "Tuesday" },
];
const buttons = (c: HTMLElement) => Array.from(c.querySelectorAll("button"));
const posted = (c: HTMLElement) => new FormData(c.querySelector("form")!).getAll("days");

describe("ToggleChip", () => {
  it("circle shape has no check icon and carries the title", () => {
    const c = mount(createElement(ToggleChip, { on: true, onToggle: () => {}, shape: "circle", title: "Monday", children: "M" }));
    const b = buttons(c)[0];
    expect(b.className).toContain("rounded-full");
    expect(b.querySelector("svg")).toBeNull();
    expect(b.title).toBe("Monday");
  });

  it("pill shape shows the check when on", () => {
    const c = mount(createElement(ToggleChip, { on: true, onToggle: () => {}, children: "Core" }));
    expect(buttons(c)[0].querySelector("svg")).not.toBeNull();
  });

  it("stays put and keeps its state when it has a reason it can't change", () => {
    const onToggle = vi.fn();
    const c = mount(createElement(ToggleChip, { on: true, onToggle, disabledReason: "Only mentors can set this.", children: "Good" }));
    const b = buttons(c)[0];
    click(b);
    expect(onToggle).not.toHaveBeenCalled();
    expect(b.disabled).toBe(false);
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("ToggleChipGroup", () => {
  it("posts each picked value as a repeated field in option order", () => {
    const c = mount(createElement("form", null, createElement(ToggleChipGroup, { name: "days", options, ariaLabel: "Meets on", shape: "circle" })));
    expect(posted(c)).toEqual([]);
    click(buttons(c)[2]);
    click(buttons(c)[0]);
    expect(posted(c)).toEqual(["0", "2"]);
    click(buttons(c)[0]);
    expect(posted(c)).toEqual(["2"]);
    expect(buttons(c)[2].getAttribute("aria-pressed")).toBe("true");
  });

  it("starts from defaultValue", () => {
    const c = mount(createElement("form", null, createElement(ToggleChipGroup, { name: "days", options, ariaLabel: "x", defaultValue: ["1"] })));
    expect(posted(c)).toEqual(["1"]);
  });

  it("is controlled when value is given and reports changes", () => {
    const onChange = vi.fn();
    const c = mount(createElement("form", null, createElement(ToggleChipGroup, { name: "days", options, ariaLabel: "x", value: ["1"], onChange })));
    click(buttons(c)[2]);
    expect(onChange).toHaveBeenCalledWith(["1", "2"]);
    expect(posted(c)).toEqual(["1"]);
  });

  it("posts nothing without a name and labels the group", () => {
    const c = mount(createElement("form", null, createElement(ToggleChipGroup, { options, ariaLabel: "Meets on", defaultValue: ["1"] })));
    expect(c.querySelector("input")).toBeNull();
    expect(c.querySelector("[role=group]")!.getAttribute("aria-label")).toBe("Meets on");
  });
});
