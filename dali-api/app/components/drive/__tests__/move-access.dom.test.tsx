// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { AccessChangeList, confirmAccessChange } from "~/components/drive/move-access";
import type { AccessChange } from "~/drive/lib/access-change";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = "";
});

const change = (over: Partial<AccessChange> = {}): AccessChange => ({
  changes: true,
  crossSpace: true,
  gains: [{ label: "Bike Share project team", count: 7 }],
  loses: [{ label: "Tutor Match project team", count: 5 }, { label: "Mary Reed" }],
  keeps: [{ label: "You" }],
  ...over,
});

function show(c: AccessChange) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  act(() => createRoot(el).render(createElement(AccessChangeList, { change: c })));
  return el;
}

describe("AccessChangeList", () => {
  it("says why access changes and groups who gains, loses and keeps it", () => {
    const el = show(change());
    expect(el.textContent).toContain("It's moving to another space, so who can see it will change.");
    expect(el.querySelector('[data-testid="move-access-gains"]')?.textContent).toContain("Bike Share project team (7 people)");
    const loses = el.querySelector('[data-testid="move-access-loses"]')!;
    expect(loses.textContent).toContain("Tutor Match project team (5 people)");
    expect(loses.textContent).toContain("Mary Reed");
    expect(el.querySelector('[data-testid="move-access-keeps"]')?.textContent).toContain("You");
    const headings = Array.from(el.querySelectorAll("h3")).map((h) => h.textContent);
    expect(headings).toEqual(["Gains access", "Loses access", "Keep access"]);
  });

  it("uses the same-space wording and leaves out an empty group", () => {
    const el = show(change({ crossSpace: false, loses: [] }));
    expect(el.textContent).toContain("Who can see it will change.");
    expect(el.textContent).not.toContain("another space");
    expect(el.querySelector('[data-testid="move-access-loses"]')).toBeNull();
  });
});

describe("confirmAccessChange", () => {
  it("titles the confirm with the item and destination and offers Move to the destination", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    expect(await confirmAccessChange({ confirm }, { names: ["Sprint 4 retro"], destination: "Research", change: change() })).toBe(true);
    expect(confirm.mock.calls[0][0]).toMatchObject({ title: 'Move "Sprint 4 retro" to Research?', confirmLabel: "Move to Research" });
  });

  it("counts a selection in the title", async () => {
    const confirm = vi.fn().mockResolvedValue(false);
    expect(await confirmAccessChange({ confirm }, { names: ["a", "b", "c"], destination: "Research", change: change() })).toBe(false);
    expect(confirm.mock.calls[0][0].title).toBe("Move 3 items to Research?");
  });

  it("falls back to a general line when there is no preview", async () => {
    const confirm = vi.fn().mockResolvedValue(true);
    await confirmAccessChange({ confirm }, { names: ["a"], destination: "Core", change: null });
    expect(confirm.mock.calls[0][0].description).toBe("Who can see it may change.");
  });
});
