// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { ProjectIconPicker } from "../ProjectIconPicker";

const addButton = (c: HTMLElement) => [...c.querySelectorAll("button")].find((b) => b.textContent === "Add icon")!;

describe("ProjectIconPicker", () => {
  it("draws the empty Add icon chip in band colors on the band", () => {
    const { container } = renderDom(<ProjectIconPicker iconEmoji={null} editing tone="band" onChange={vi.fn()} />);
    const classes = addButton(container).className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["bg-os-on-band/10", "text-os-on-band-meta"]));
    expect(classes).not.toContain("text-muted-foreground");
    expect(classes.some((c) => c.startsWith("border"))).toBe(false);
  });

  it("keeps the muted chip everywhere else", () => {
    const { container } = renderDom(<ProjectIconPicker iconEmoji={null} editing onChange={vi.fn()} />);
    const classes = addButton(container).className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["bg-os-btn", "text-muted-foreground"]));
    expect(classes.some((c) => c.startsWith("border"))).toBe(false);
  });

  it("gives the empty chip a full-size tap target on touch screens", () => {
    const { container } = renderDom(<ProjectIconPicker iconEmoji={null} editing onChange={vi.fn()} />);
    expect(addButton(container).className.split(" ")).toContain("touch:min-h-[40px]");
  });
});
