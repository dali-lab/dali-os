// @vitest-environment jsdom
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";
import AttendancePage from "../attendance";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({}));
vi.mock("~/lib/attendance-feed.server", () => ({}));

it("distinguishes check-in and menu controls for recurring events with the same title", () => {
  const events = ["2026-03-02T17:00:00Z", "2026-03-09T17:00:00Z"].map((startsAt) => ({
    id: startsAt, meetingId: "demo", title: "Team sync", occurrenceStart: startsAt, startsAt,
    attendees: [], invited: 0, checkedIn: 0, canEdit: true, recurring: true,
  }));
  const router = createMemoryRouter([{ path: "/", id: "events", Component: AttendancePage }], {
    hydrationData: { loaderData: { events: { events, q: "", nextCursor: null } } },
  });
  const { container } = renderDom(<DialogProvider><RouterProvider router={router} /></DialogProvider>);
  for (const prefix of ["Check in or mark attendance for Team sync", "Event options for Team sync"]) {
    const actions = container.querySelectorAll(`[aria-label^="${prefix}"]`);
    expect(actions.length).toBe(2);
    expect(actions[0].getAttribute("aria-label")).not.toBe(actions[1].getAttribute("aria-label"));
  }
});
