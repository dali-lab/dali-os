// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { Plus } from "lucide-react";
import { renderDom } from "~/test-utils/render";
import { IconButton, iconButtonClass } from "~/components/ui/IconButton";
import { Button } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import { SortableTh } from "~/components/ui/SortableTh";
import { InfoTip, Tooltip } from "~/components/ui/floating/Tooltip";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { TOUCH_HIT_AREA } from "~/components/ui/touch-target";
import { ModalFooter } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { PAGE_BAR_BUTTON } from "~/components/shell/PageBar";

const CSS = readFileSync(join(import.meta.dirname, "../../../app.css"), "utf8");

describe("touch targets on hover-less devices", () => {
  it("every icon button grows to 40px, the page bar's included", () => {
    expect(CSS).toMatch(/@media \(hover: none\) \{\s*\.os-icon-btn \{\s*min-width: 40px;\s*min-height: 40px;/);
    const { container } = renderDom(<IconButton label="Add" icon={Plus} />);
    expect(container.querySelector("button")!.classList.contains("os-icon-btn")).toBe(true);
    expect(PAGE_BAR_BUTTON).toBe(iconButtonClass("md"));
  });

  it("every field and select trigger is 40px tall", () => {
    expect(CSS).toMatch(/@media \(hover: none\) \{\s*\.os-input:not\(\.os-input--bare, textarea\),\s*\.os-trigger \{\s*min-height: 40px;/);
  });

  it("an info tip and a toggle chip are easy to hit", () => {
    const { container } = renderDom(
      <>
        <InfoTip content="Why" />
        <ToggleChip on={false} onToggle={() => {}}>Mon</ToggleChip>
      </>,
    );
    const [tip, chip] = container.querySelectorAll("button");
    expect(tip.className).toContain(TOUCH_HIT_AREA);
    expect(chip.className).toMatch(/touch:(min-)?h-\[40px\]/);
  });

  it("every Button is 40px tall", () => {
    expect(CSS).toMatch(/@media \(hover: none\) \{\s*\.dali-btn \{\s*min-height: 40px;/);
    const { container } = renderDom(<Button size="sm">Save</Button>);
    expect(container.querySelector("button")!.classList.contains("dali-btn")).toBe(true);
  });

  it("an inactive sort arrow shows faintly on touch", () => {
    const { container } = renderDom(
      <table>
        <thead>
          <tr>
            <SortableTh label="Name" sortKey="name" sort={{ key: "date", dir: "asc" }} onSort={() => {}} />
          </tr>
        </thead>
      </table>,
    );
    expect(container.querySelector("svg")!.getAttribute("class")).toContain("touch:opacity-40");
    expect(container.querySelector("button")!.className).toContain(TOUCH_HIT_AREA);
  });
});

describe("names in tables", () => {
  it.each(["core/components/access/RolesDomainsPage.tsx", "forms/components/VersionResults.tsx"])("%s: are easy to hit", (file) => {
    const src = readFileSync(join(import.meta.dirname, "../../..", file), "utf8");
    expect(src).toMatch(/cn\("text-left [^"]*hover:underline", TOUCH_HIT_AREA\)/);
  });
});

describe("narrow screens", () => {
  it("a Segmented that does not fill its row scrolls sideways below md", () => {
    const { container } = renderDom(
      <Segmented ariaLabel="View" value="a" options={["a", "b", "c", "d", "e", "f"].map((v) => ({ value: v, label: `Option ${v}` }))} />,
    );
    const group = container.querySelector("[role='radiogroup']")!;
    expect(group.className).toContain("max-md:overflow-x-auto");
    expect(group.className).toContain("max-md:max-w-full");
  });

  it("a modal card caps itself to the dynamic viewport below md", () => {
    expect(modalCardClass()).toContain("max-h-[85vh]");
    expect(modalCardClass()).toContain("max-md:max-h-[85dvh]");
  });

  it("modal footer buttons wrap below md", () => {
    const { container } = renderDom(<ModalFooter onCancel={() => {}}>x</ModalFooter>);
    expect(container.firstElementChild!.className).toContain("max-md:flex-wrap");
  });
});

describe("Tooltip", () => {
  it("does not open from a touch", () => {
    vi.useFakeTimers();
    renderDom(
      <Tooltip content="Add a row">
        <button type="button">Add</button>
      </Tooltip>,
    );
    const button = document.querySelector("button")!;
    act(() => void button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" })));
    act(() => void button.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "touch" })));
    act(() => void button.dispatchEvent(new MouseEvent("mouseenter")));
    act(() => void button.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })));
    act(() => void vi.advanceTimersByTime(1000));
    expect(document.querySelector("[role='tooltip']")).toBeNull();
    vi.useRealTimers();
  });
});
