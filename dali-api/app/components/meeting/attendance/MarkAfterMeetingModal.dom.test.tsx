// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MarkAfterMeetingModal } from "./MarkAfterMeetingModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const onSubmit = vi.fn();
const onClose = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <MarkAfterMeetingModal
        name="Theo Abernathy"
        meetingTitle="Product review"
        startIso="2026-12-18T12:00:00.000Z"
        endIso="2026-12-18T13:00:00.000Z"
        onSubmit={onSubmit}
        onClose={onClose}
      />,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("MarkAfterMeetingModal", () => {
  it("sits on the shared fixed overlay so it shows over the page", () => {
    const overlay = document.querySelector<HTMLElement>("[role='dialog']")!;
    expect(overlay.className).toContain("fixed");
    expect(overlay.className).toContain("inset-0");
    expect(overlay.className).toContain("bg-os-overlay");
  });

  it("stretches On time / Late across the modal", () => {
    const group = document.querySelector<HTMLElement>("[aria-label='Arrival']")!;
    expect(group.className).toContain("w-full");
  });

  it("marks them on time", () => {
    const onTime = [...document.querySelectorAll<HTMLElement>("button, [role='radio']")].find((b) => b.textContent === "On time")!;
    act(() => onTime.click());
    const submit = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Mark here")!;
    act(() => submit.click());
    expect(onSubmit).toHaveBeenCalledWith({ late: false, arrivedAt: null });
  });
});
