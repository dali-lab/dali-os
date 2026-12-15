// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { click, renderDom } from "~/test-utils/render";
import { SearchEventsButton } from "~/calendar/components/SearchEventsButton";

function mount(props: Partial<Parameters<typeof SearchEventsButton>[0]> = {}) {
  const onToggle = vi.fn();
  const view = renderDom(
    createElement(SearchEventsButton, { open: false, onToggle, shortcutEnabled: true, className: "", ...props }),
  );
  const button = view.container.querySelector<HTMLButtonElement>("button[aria-label='Search events']")!;
  return { ...view, onToggle, button };
}

const RECT = expect.objectContaining({ top: expect.any(Number), width: expect.any(Number) });

function press(key: string, target: EventTarget = window, init: KeyboardEventInit = {}) {
  const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(ev);
  });
  return ev;
}

describe("SearchEventsButton", () => {
  it("opens search anchored to itself, and closes it when already open", () => {
    const { button, onToggle, rerender } = mount();
    click(button);
    expect(onToggle).toHaveBeenLastCalledWith(RECT);
    rerender(createElement(SearchEventsButton, { open: true, onToggle, shortcutEnabled: true, className: "" }));
    expect(button.getAttribute("aria-expanded")).toBe("true");
    click(button);
    expect(onToggle).toHaveBeenLastCalledWith(null);
  });

  it("opens on / and keeps the slash out of the page", () => {
    const { onToggle } = mount();
    const ev = press("/");
    expect(onToggle).toHaveBeenCalledWith(RECT);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("leaves / alone while typing in a field", () => {
    const { onToggle, container } = mount();
    const input = document.createElement("input");
    container.appendChild(input);
    const ev = press("/", input);
    expect(onToggle).not.toHaveBeenCalled();
    expect(ev.defaultPrevented).toBe(false);
  });

  it("ignores / with a modifier, while another dialog is open, and once search is open", () => {
    const first = mount();
    press("/", window, { metaKey: true });
    expect(first.onToggle).not.toHaveBeenCalled();
    first.unmount();

    const blocked = mount({ shortcutEnabled: false });
    press("/");
    expect(blocked.onToggle).not.toHaveBeenCalled();
    blocked.unmount();

    const open = mount({ open: true });
    press("/");
    expect(open.onToggle).not.toHaveBeenCalled();
  });
});
