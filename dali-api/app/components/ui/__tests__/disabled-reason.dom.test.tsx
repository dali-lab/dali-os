// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";
import { Button } from "../Button";
import { InfoTip } from "../floating";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
const tip = () => document.querySelector('[role="tooltip"]')?.textContent ?? null;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))));
const tap = async (el: Element) => {
  act(() => {
    el.dispatchEvent(Object.assign(new MouseEvent("pointerdown", { bubbles: true }), { pointerType: "touch" }));
    (el as HTMLElement).click();
  });
  await settle();
};

describe("a button that can't be used yet", () => {
  it("stays reachable, says why on focus, and does nothing", async () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    const { container } = renderDom(
      <form onSubmit={onSubmit}>
        <Button type="submit" onClick={onClick} disabledReason="Pass every check first.">Finish</Button>
      </form>,
    );
    const button = getButton(container, "Finish");
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    act(() => button.focus());
    await settle();
    expect(tip()).toBe("Pass every check first.");
    click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("says why on tap", async () => {
    const { container } = renderDom(<Button disabledReason="Pass every check first.">Finish</Button>);
    await tap(getButton(container, "Finish"));
    expect(tip()).toBe("Pass every check first.");
  });

  it("is an ordinary button without a reason", () => {
    const onClick = vi.fn();
    const { container } = renderDom(<Button disabledReason={false} onClick={onClick}>Finish</Button>);
    click(getButton(container, "Finish"));
    expect(onClick).toHaveBeenCalledOnce();
    expect(getButton(container, "Finish").hasAttribute("aria-disabled")).toBe(false);
  });
});

describe("InfoTip", () => {
  it("opens on tap, closes on the next, and never submits the form around it", async () => {
    const onSubmit = vi.fn();
    const { container } = renderDom(<form onSubmit={onSubmit}><InfoTip content="Why this matters." /></form>);
    const icon = container.querySelector("button")!;
    await tap(icon);
    expect(tip()).toBe("Why this matters.");
    await tap(icon);
    expect(tip()).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("is big enough to tap", () => {
    const { container } = renderDom(<InfoTip content="Why." />);
    expect(container.querySelector("button")!.className).toContain("touch:after:-inset-2.5");
  });
});
