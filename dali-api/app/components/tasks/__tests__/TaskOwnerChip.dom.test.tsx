// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { TaskOwnerChip } from "../TaskFieldChips";

const roster = [
  { userId: "u1", name: "Ada Lovelace", photoUrl: "https://img.test/ada.png" },
  { userId: "u2", name: "Grace Hopper" },
];

function mount(value: string, name = "") {
  const onChange = vi.fn();
  const { container } = renderDom(
    <TaskOwnerChip value={value} name={name} roster={roster} rosterLabel="On this project" rosterOnly onChange={onChange} ariaLabel="Owner" />,
  );
  return { container, onChange };
}
const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];

describe("TaskOwnerChip", () => {
  it("shows each person's photo, or their initial without one", () => {
    const { container, onChange } = mount("");
    act(() => container.querySelector("input")!.focus());
    const [ada, grace] = options();
    expect(ada.querySelector("img")?.getAttribute("src")).toContain("ada.png");
    expect(grace.querySelector("img")).toBeNull();
    expect(grace.querySelector('[aria-label="Grace Hopper"]')?.textContent).toBe("G");
    click(grace);
    expect(onChange).toHaveBeenCalledWith("u2", "Grace Hopper");
  });

  it("shows the current owner's photo on the chip", () => {
    expect(mount("u1").container.querySelector("img")?.getAttribute("src")).toContain("ada.png");
  });

  it("falls back to an initial for an owner who left the roster", () => {
    const { container } = mount("gone", "Lin Park");
    expect(container.querySelector('[aria-label="Lin Park"]')?.textContent).toBe("L");
    expect(container.querySelector("input")!.value).toBe("Lin Park");
  });
});
