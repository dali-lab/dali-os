// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HistoryDrawer } from "../HistoryDrawer";
import { JourneySettingsDrawer } from "../JourneySettingsDrawer";
import { mod } from "~/journeys/lib/__tests__/fixtures";
import type { Journey } from "~/journeys/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("JourneySettingsDrawer", () => {
  const JOURNEY: Journey = { id: "j1", title: "Web", description: "Old", modules: [mod("a")] };
  let journey: Journey;
  const render = (over: Partial<Journey> = {}, isLive = false) => {
    journey = { ...JOURNEY, ...over };
    act(() =>
      root.render(<JourneySettingsDrawer journey={journey} isLive={isLive} onChange={(fn) => (journey = fn(journey))} onClose={() => undefined} />),
    );
  };
  const toggle = () => act(() => document.querySelector<HTMLInputElement>("input[type=checkbox]")!.click());

  it("changes the description", () => {
    render();
    const field = document.querySelector<HTMLTextAreaElement>("[role=dialog] textarea")!;
    expect(field.value).toBe("Old");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "New");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(journey).toEqual({ ...JOURNEY, description: "New" });
  });

  it("recommends the journey, and takes the mark off again", () => {
    render();
    toggle();
    expect(journey.recommended).toBe(true);
    render({ recommended: true });
    toggle();
    expect(journey.recommended).toBeUndefined();
  });

  it("says when the change reaches learners", () => {
    render({}, true);
    expect(document.body.textContent).toContain("These wait with your other edits until you press Publish changes.");
    render({}, false);
    expect(document.body.textContent).toContain("Nobody else sees them until you publish.");
  });
});

describe("HistoryDrawer", () => {
  it("scrolls to the older versions and restores one", async () => {
    const revision = (id: string) => ({ id, createdAt: "2026-12-01T00:00:00Z", kind: "edit", versionNumber: null, author: null, changes: [] });
    const onRestore = vi.fn();
    const Stub = createRoutesStub([
      { path: "/", Component: () => <HistoryDrawer open onClose={() => undefined} historyPath="/history" canRestore onRestore={onRestore} /> },
      { path: "/history", loader: () => ({ revisions: ["r3", "r2", "r1"].map(revision) }) },
    ]);
    await act(async () => root.render(<Stub />));
    await vi.waitFor(() => expect(document.querySelectorAll("ol > li")).toHaveLength(3));
    expect(document.querySelector("ol")!.closest(".overflow-y-auto")).not.toBeNull();
    const restore = [...document.querySelectorAll("button")].filter((b) => b.textContent === "Restore this version");
    expect(restore).toHaveLength(2);
    act(() => restore[1].click());
    expect(onRestore).toHaveBeenCalledWith("r1");
  });
});
