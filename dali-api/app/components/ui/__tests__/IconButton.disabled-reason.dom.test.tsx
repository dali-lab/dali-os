// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { Pencil } from "lucide-react";
import { click, renderDom } from "~/test-utils/render";
import { IconButton } from "~/components/ui/IconButton";

describe("an icon button that can't be used", () => {
  it("stays reachable by keyboard, does nothing, and says why on focus", async () => {
    const onClick = vi.fn();
    const { container } = renderDom(
      <IconButton label="Edit event" icon={Pencil} onClick={onClick} disabledReason="Ada organizes this event" />,
    );
    const button = container.querySelector<HTMLButtonElement>("button[aria-label='Edit event']")!;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    click(button);
    expect(onClick).not.toHaveBeenCalled();
    await act(async () => button.focus());
    await vi.waitFor(() => expect(document.body.textContent).toContain("Ada organizes this event"));
  });

  it("works as usual with no reason", () => {
    const onClick = vi.fn();
    const { container } = renderDom(<IconButton label="Edit event" icon={Pencil} onClick={onClick} disabledReason={null} />);
    click(container.querySelector("button")!);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
