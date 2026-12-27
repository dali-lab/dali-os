// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CheckInPanel } from "~/components/CheckInPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const window = { startIso: "2026-12-18T15:00:00.000Z", endIso: "2026-12-18T16:00:00.000Z" };
const BEFORE = new Date("2026-12-18T14:00:00.000Z").getTime();
const DURING = new Date("2026-12-18T15:10:00.000Z").getTime();
const AFTER = new Date("2026-12-18T16:30:00.000Z").getTime();

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function mount(now: number, { organizer = false, present = false } = {}) {
  act(() =>
    root.render(
      createElement(CheckInPanel, {
        meetingId: "m1",
        meetingLabel: "All-lab",
        viewerInvited: true,
        initialPresent: present,
        checkInUrl: organizer ? "https://x.test/calendar/check-in/m1" : null,
        checkInQrSvg: organizer ? "<svg></svg>" : null,
        window,
        now: () => now,
      }),
    ),
  );
}

const checkInButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Check in");
const link = () => container.querySelector("a[href='https://x.test/calendar/check-in/m1']");

describe("CheckInPanel window", () => {
  it("says when check-in opens and has no button before the window", () => {
    mount(BEFORE);
    expect(checkInButton()).toBeUndefined();
    expect(container.textContent).toContain("Check-in opens 9:45 AM.");
  });

  it("offers Check in while the window is open", () => {
    mount(DURING);
    expect(checkInButton()).toBeDefined();
  });

  it("drops the button for attendees once the window closes", () => {
    mount(AFTER);
    expect(checkInButton()).toBeUndefined();
    expect(container.textContent).toContain("Check-in closed.");
  });

  it("keeps saying they checked in after the window closes", () => {
    mount(AFTER, { present: true });
    expect(container.textContent).toContain("You’re checked in.");
  });

  it("keeps the QR and PDF for organizers but hides the live link after close", () => {
    mount(AFTER, { organizer: true });
    expect(container.querySelector("[aria-label='Open QR code fullscreen']")).not.toBeNull();
    expect(container.textContent).toContain("Download PDF");
    expect(link()).toBeNull();
  });

  it("shows organizers the link before and during the window", () => {
    mount(BEFORE, { organizer: true });
    expect(link()).not.toBeNull();
    mount(DURING, { organizer: true });
    expect(link()).not.toBeNull();
  });
});
