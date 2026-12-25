// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { Undo2 } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { click, renderDom } from "~/test-utils/render";

describe("IconButton with a reason it can't be used", () => {
  it("stays reachable, keeps its name and does nothing", () => {
    const onClick = vi.fn();
    const { container } = renderDom(<IconButton label="Undo" icon={Undo2} onClick={onClick} disabledReason="Nothing to undo" />);
    const button = container.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe("Undo");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.disabled).toBe(false);
    click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
