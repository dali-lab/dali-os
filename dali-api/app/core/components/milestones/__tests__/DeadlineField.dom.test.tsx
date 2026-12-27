// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { click, mount, unmount } from "~/components/ui/__tests__/dom";
import { DeadlineField, ITEM_CONTROL_CLASS, formatDeadline } from "../DeadlineField";

afterEach(unmount);

describe("formatDeadline", () => {
  it("reads as a short due date", () => {
    expect(formatDeadline("2026-12-04")).toBe("Due Dec 4");
    expect(formatDeadline("2027-01-15")).toBe("Due Jan 15");
  });
});

describe("DeadlineField", () => {
  it("invites a deadline when none is set", () => {
    const root = mount(createElement(DeadlineField, { value: null, onChange: vi.fn() }));
    expect(root.textContent).toContain("Deadline");
    expect(root.querySelector('button[aria-label="Clear deadline"]')).toBeNull();
  });

  it("shows the due date and clears it", () => {
    const onChange = vi.fn();
    const root = mount(createElement(DeadlineField, { value: "2026-12-04", onChange }));
    expect(root.textContent).toContain("Due Dec 4");
    click(root.querySelector('button[aria-label="Clear deadline"]')!);
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("uses the shared item control look, set or not", () => {
    for (const value of [null, "2026-12-04"]) {
      const root = mount(createElement(DeadlineField, { value, onChange: vi.fn() }));
      const trigger = root.querySelector('button[aria-label="Deadline"]') ?? root.querySelector("button")!;
      for (const cls of ITEM_CONTROL_CLASS.split(" ")) expect(trigger.classList.contains(cls)).toBe(true);
      unmount();
    }
  });
});
