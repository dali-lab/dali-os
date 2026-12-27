// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { click, getButton, renderDom } from "~/test-utils/render";
import { DEFAULT_BOARD_PREFS } from "../../lib/partner-board";
import { BoardDisplayButton } from "../BoardDisplayButton";

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));

async function open(prefs = DEFAULT_BOARD_PREFS) {
  const onChange = vi.fn();
  const { container } = renderDom(<BoardDisplayButton prefs={prefs} counts={{ paused: 3, rejectedPastTerms: 1 }} onChange={onChange} />);
  click(getButton(container, "Display"));
  await act(async () => {});
  return onChange;
}
const toggles = () => [...document.querySelectorAll<HTMLInputElement>("input[role=switch]")];

describe("BoardDisplayButton", () => {
  it("names each kind of card it can hide, how many there are, and whether they show", async () => {
    await open();
    expect(toggles().map((t) => [t.closest("label")!.textContent, t.checked])).toEqual([["Paused 3", true], ["Rejected in past terms 1", false]]);
  });

  it("turns each kind on and off by itself", async () => {
    const onChange = await open();
    for (const t of toggles()) click(t);
    expect(onChange.mock.calls).toEqual([[{ showPaused: false }], [{ showRejectedPastTerms: true }]]);
  });

  it("changes only the order", async () => {
    const onChange = await open({ ...DEFAULT_BOARD_PREFS, sort: "fee" });
    const select = document.querySelector<HTMLElement>("[aria-label='Order cards by']")!;
    expect(select.textContent).toContain("Fee");
    click(select);
    await act(async () => {});
    click([...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent === "Last activity")!);
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ sort: "last-contact" });
  });
});
