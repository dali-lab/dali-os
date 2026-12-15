// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { Plus } from "lucide-react";
import { renderDom } from "~/test-utils/render";
import { IconButton } from "~/components/ui/IconButton";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import { SortableTh } from "~/components/ui/SortableTh";
import { Tooltip } from "~/components/ui/floating/Tooltip";
import { ModalFooter } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { PAGE_BAR_BUTTON } from "~/components/shell/PageBar";
import { OVERFLOW_BUTTON } from "~/components/shell/OverflowMenu";

const TOUCH_40 = ["touch:min-h-[40px]", "touch:min-w-[40px]"];

describe("touch targets on hover-less devices", () => {
  it("IconButton grows to 40px", () => {
    const { container } = renderDom(<IconButton label="Add" icon={Plus} />);
    const classes = container.querySelector("button")!.className.split(" ");
    for (const c of TOUCH_40) expect(classes).toContain(c);
  });

  it("small and extra small Buttons are 40px tall; md keeps its own height", () => {
    expect(buttonClasses("primary", "sm")).toContain("touch:min-h-[40px]");
    expect(buttonClasses("primary", "xs")).toContain("touch:min-h-[40px]");
    expect(buttonClasses("primary", "md")).not.toContain("touch:min-h-[40px]");
    const { container } = renderDom(<Button size="sm">Save</Button>);
    expect(container.querySelector("button")!.className).toContain("touch:min-h-[40px]");
  });

  it("page bar and overflow buttons grow to 40px", () => {
    for (const cls of [PAGE_BAR_BUTTON, OVERFLOW_BUTTON]) for (const c of TOUCH_40) expect(cls).toContain(c);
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
