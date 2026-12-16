// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { act } from "react";
import { renderDom, getButton } from "~/test-utils/render";
import { PiPicker } from "../PiPicker";

const core = [
  { userId: "u-ada", name: "Ada Lovelace", photoUrl: "https://example.edu/ada.png" },
  { userId: "u-grace", name: "Grace Hopper", photoUrl: null },
];

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    input.focus();
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const options = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button[role='option']"));
const input = (c: HTMLElement) => c.querySelector<HTMLInputElement>("input[role='combobox']")!;

describe("PiPicker", () => {
  it("searches the Core members and shows their photos", () => {
    const { container } = renderDom(<PiPicker value={null} pi={null} coreMembers={core} onChange={() => {}} />);
    typeInto(input(container), "love");
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining("Ada Lovelace")]);
    expect(options()[0].querySelector("img")?.getAttribute("src")).toBe("https://example.edu/ada.png");
  });

  it("only offers Core members", () => {
    const { container } = renderDom(<PiPicker value={null} pi={null} coreMembers={core} onChange={() => {}} />);
    typeInto(input(container), "a");
    expect(options()).toHaveLength(2);
  });

  it("reports the picked member's id", () => {
    const onChange = vi.fn();
    const { container } = renderDom(<PiPicker value={null} pi={null} coreMembers={core} onChange={onChange} />);
    typeInto(input(container), "hop");
    act(() => options()[0].dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onChange).toHaveBeenCalledWith("u-grace");
  });

  it("keeps showing a PI who is no longer Core, and clears to null", () => {
    const onChange = vi.fn();
    const alan = { userId: "u-alan", name: "Alan Turing" };
    const { container } = renderDom(<PiPicker value="u-alan" pi={alan} coreMembers={core} onChange={onChange} />);
    expect(input(container).value).toBe("Alan Turing");
    act(() => getButton(container, "No PI").click());
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
