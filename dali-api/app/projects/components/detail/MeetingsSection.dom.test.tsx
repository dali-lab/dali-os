// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { MemoryRouter } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));

import { renderDom } from "~/test-utils/render";
import { MeetingsSection } from "./MeetingsSection";

const meetings = [
  { id: "m1", title: "Weekly sync", startsAt: "2026-10-20T15:00:00.000Z", durationMinutes: 60 },
  { id: "m2", title: "Retro", startsAt: "2026-10-21T15:00:00.000Z", durationMinutes: 30 },
];

describe("MeetingsSection", () => {
  it("links each row to its own meeting page", () => {
    const { container } = renderDom(
      <MemoryRouter>
        <MeetingsSection meetings={meetings} />
      </MemoryRouter>,
    );

    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));

    expect(hrefs).toEqual(["/calendar/meeting/m1", "/calendar/meeting/m2"]);
  });

  it("draws nothing off the Meetings tab when there are no meetings", () => {
    const { container } = renderDom(
      <MemoryRouter>
        <MeetingsSection meetings={[]} />
      </MemoryRouter>,
    );

    expect(container.textContent).toBe("");
  });

  it("shows the week slot art on the standalone tab with no meetings", () => {
    const { container } = renderDom(
      <MemoryRouter>
        <MeetingsSection meetings={[]} standalone />
      </MemoryRouter>,
    );

    expect(container.querySelector('[data-empty-state-art="week-slot"]')).not.toBeNull();
    expect(container.textContent).toContain("No meetings scheduled");
  });
});
