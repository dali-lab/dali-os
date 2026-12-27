// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { ConflictResolution } from "~/journeys/components/editor/ConflictResolution";
import { renderDom } from "~/test-utils/render";
import type { MergeConflict } from "~/journeys/lib/journey-merge";

const conflicts = [
  { id: "a", label: "Module 1 title", path: {}, mine: "My title", theirs: "Their title" },
  { id: "b", label: "Module 2 title", path: {}, mine: "Mine 2", theirs: "Theirs 2" },
] as unknown as MergeConflict[];

const dialog = () => document.body.querySelector("[role='dialog']");
const button = (name: string) =>
  [...document.body.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === name);
const click = (el: HTMLElement | undefined) => act(async () => el!.click());
const esc = () => act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));

describe("ConflictResolution", () => {
  it("shows the dialog with both sides, defaulting to theirs", () => {
    renderDom(<ConflictResolution conflicts={conflicts} onResolve={vi.fn()} />);
    expect(dialog()?.textContent).toContain("Resolve overlapping changes");
    expect(dialog()?.textContent).toContain("Someone saved changes to 2 things you were editing. Everything else was merged.");
    expect(dialog()?.textContent).toContain("“Their title”");
    expect(dialog()?.textContent).toContain("“My title”");
    expect(dialog()?.textContent).toContain("Keeping everyone else's version. Closing leaves your edits unsaved.");
    expect(button("Resolve conflict")).toBeUndefined();
  });

  it("Not now closes without resolving and leaves a Resolve conflict button that reopens it", async () => {
    const onResolve = vi.fn();
    renderDom(<ConflictResolution conflicts={conflicts} onResolve={onResolve} />);
    await click(button("Not now"));
    expect(dialog()).toBeNull();
    expect(onResolve).not.toHaveBeenCalled();
    await click(button("Resolve conflict"));
    expect(dialog()).not.toBeNull();
    expect(button("Resolve conflict")).toBeUndefined();
  });

  it("Escape dismisses without resolving", async () => {
    const onResolve = vi.fn();
    renderDom(<ConflictResolution conflicts={conflicts} onResolve={onResolve} />);
    await esc();
    expect(dialog()).toBeNull();
    expect(onResolve).not.toHaveBeenCalled();
    expect(button("Resolve conflict")).toBeDefined();
  });

  it("Apply and save resolves with the ids kept as yours", async () => {
    const onResolve = vi.fn();
    renderDom(<ConflictResolution conflicts={conflicts} onResolve={onResolve} />);
    const yours = [...document.body.querySelectorAll<HTMLElement>("[role='radio']")].filter((r) => r.textContent?.startsWith("Yours"));
    await click(yours[1]);
    expect(dialog()?.textContent).toContain("Keeping your version of 1 of 2.");
    await click(button("Apply and save"));
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect([...onResolve.mock.calls[0][0]]).toEqual(["b"]);
  });

  it("Apply with no changes keeps everyone else's version", async () => {
    const onResolve = vi.fn();
    renderDom(<ConflictResolution conflicts={conflicts} onResolve={onResolve} />);
    await click(button("Apply and save"));
    expect([...onResolve.mock.calls[0][0]]).toEqual([]);
  });
});
