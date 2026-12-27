// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  CancelledMeetingBanner,
  cancelledMeetingLine,
  type CancelledMeeting,
} from "~/components/meeting/CancelledMeetingBanner";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const meeting: CancelledMeeting = {
  meetingId: "m1",
  meetingTitle: "Onboarding check-in",
  occurrenceIso: "2026-01-19T15:00:00.000Z",
  cancelledOnIso: "2026-01-14T16:00:00.000Z",
};

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  if (!root) return;
  act(() => root.unmount());
  container.remove();
});

describe("cancelledMeetingLine", () => {
  it("says when the meeting was cancelled", () => {
    expect(cancelledMeetingLine(meeting)).toBe("Onboarding check-in was cancelled on Jan 14.");
  });

  it("names the date of the occurrence when the cancel date is not known", () => {
    expect(cancelledMeetingLine({ ...meeting, cancelledOnIso: null })).toBe(
      "Onboarding check-in on Jan 19 was cancelled.",
    );
  });
});

describe("CancelledMeetingBanner", () => {
  it("links to the meeting page on the note's occurrence", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const router = createMemoryRouter([{ path: "/", element: createElement(CancelledMeetingBanner, { meeting }) }]);
    act(() => root.render(createElement(RouterProvider, { router })));
    const link = container.querySelector("a")!;
    expect(link.textContent).toBe("Meeting page");
    expect(link.getAttribute("href")).toBe(
      "/calendar/meeting/m1?occurrence=2026-01-19T15%3A00%3A00.000Z",
    );
  });
});
