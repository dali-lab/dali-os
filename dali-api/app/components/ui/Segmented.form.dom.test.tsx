// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { Segmented } from "./Segmented";
import { click, mount, press, unmount } from "./__tests__/dom";

afterEach(unmount);

const options = [
  { value: "Present", label: "Present" },
  { value: "Absent", label: "Absent" },
  { value: "Excused", label: "Excused" },
];
const radios = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLButtonElement>("[role=radio]"));
const form = (props: Record<string, unknown>) => mount(createElement("form", null, createElement(Segmented<string>, { ariaLabel: "Attendance", options, ...props })));
const posted = (c: HTMLElement, name: string) => new FormData(c.querySelector("form")!).getAll(name);

describe("Segmented in a form", () => {
  it("posts nothing while nothing is picked, then the picked value", () => {
    const c = form({ name: "mark", defaultValue: "" });
    expect(posted(c, "mark")).toEqual([]);
    click(radios(c)[1]);
    expect(posted(c, "mark")).toEqual(["Absent"]);
    click(radios(c)[2]);
    expect(posted(c, "mark")).toEqual(["Excused"]);
    expect(radios(c)[2].getAttribute("aria-checked")).toBe("true");
  });

  it("starts from defaultValue", () => {
    const c = form({ name: "mark", defaultValue: "Present" });
    expect(posted(c, "mark")).toEqual(["Present"]);
    expect(radios(c)[0].getAttribute("aria-checked")).toBe("true");
  });

  it("stays controlled when value is given", () => {
    const onChange = vi.fn();
    const c = form({ name: "mark", value: "Absent", onChange });
    click(radios(c)[0]);
    expect(onChange).toHaveBeenCalledWith("Present");
    expect(posted(c, "mark")).toEqual(["Absent"]);
  });

  it("posts nothing without a name", () => {
    const c = form({ defaultValue: "Present" });
    expect(c.querySelector("input")).toBeNull();
  });

  it("pills and tiles looks fill the picked option and skip the sliding thumb", () => {
    const pills = form({ look: "pills", defaultValue: "Absent" });
    expect(radios(pills)[1].className).toContain("bg-os-accent");
    expect(radios(pills)[0].className).not.toContain("bg-os-accent");
    const tiles = form({ look: "tiles", defaultValue: "Present" });
    expect(radios(tiles)[0].className).toContain("bg-os-accent text-os-on-accent");
    expect(radios(tiles)[0].className).toContain("h-7 w-7");
  });

  it("moves the pick with arrow keys, skipping disabled options, and roves tabindex", () => {
    const c = form({
      name: "mark",
      defaultValue: "Present",
      options: [options[0], { ...options[1], disabled: true }, options[2]],
    });
    expect(radios(c).map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    press(radios(c)[0], "ArrowRight");
    expect(posted(c, "mark")).toEqual(["Excused"]);
    expect(document.activeElement).toBe(radios(c)[2]);
    press(radios(c)[2], "ArrowRight");
    expect(posted(c, "mark")).toEqual(["Present"]);
  });

  it("keeps a tab stop on an enabled option if the current choice becomes disabled", () => {
    const c = form({
      value: "Present",
      options: [{ ...options[0], disabled: true }, options[1], options[2]],
    });
    expect(radios(c).map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("disables every option when disabled", () => {
    const c = form({ disabled: true, defaultValue: "Present" });
    expect(radios(c).every((r) => r.disabled)).toBe(true);
  });
});
