// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EventDetailBody } from "../WeekGrid";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(organizerName: string | undefined, withToggle = true) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(EventDetailBody, {
        title: "Weekly sync",
        timeRange: "9:00 to 10:00 AM",
        organizerName,
        footerEnd: withToggle ? createElement("button", { type: "button", "data-testid": "toggle" }, "Timesheet") : undefined,
      }),
    ),
  );
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const organizer = () => container.querySelector<HTMLElement>('[data-testid="event-organizer"]');

describe("EventDetailBody organizer footer", () => {
  it("gives the organizer its own wrapping line instead of sharing one with the timesheet toggle", () => {
    mount("DALI General Calendar and Friends of the Analytical Engine Working Group");
    const line = organizer()!;
    expect(line.textContent).toContain("Organized by DALI General Calendar");
    expect(line.className).toContain("line-clamp-2");
    expect(line.className).not.toContain("truncate");
    const toggle = container.querySelector('[data-testid="toggle"]')!;
    expect(line.contains(toggle)).toBe(false);
    expect(line.parentElement).toBe(toggle.parentElement!.parentElement);
  });

  it("shows the full organizer in a tooltip", () => {
    const full = "ada.lovelace.the.analytical.engine@dartmouth.edu";
    mount(full);
    act(() => {
      organizer()!.dispatchEvent(new FocusEvent("focus"));
      organizer()!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(document.body.querySelector("[role='tooltip']")?.textContent).toBe(full);
  });

  it("still renders the toggle alone when nobody organizes", () => {
    mount(undefined);
    expect(organizer()).toBeNull();
    expect(container.querySelector('[data-testid="toggle"]')).not.toBeNull();
  });

  it("renders no footer without an organizer or toggle", () => {
    mount(undefined, false);
    expect(container.querySelector(".border-t")).toBeNull();
  });
});
