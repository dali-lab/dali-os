// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { dotOf } from "~/projects/progress/__tests__/status-dots";
import { PartnerEpicModal, epicDatesLabel } from "../PartnerEpicModal";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const epic = {
  id: "e1",
  title: "Mentor matching",
  description: "Match alumni mentors to students.",
  status: "InProgress" as const,
  startsAt: "2026-04-06T00:00:00.000Z",
  endsAt: "2026-04-19T00:00:00.000Z",
  stories: [
    { id: "s1", title: "An alumnus can be matched", status: "InProgress" as const },
    { id: "s2", title: "Mentors get a weekly digest", status: "Backlog" as const },
  ],
};

describe("PartnerEpicModal", () => {
  it("shows the epic's worked-out status, dates, description and story statuses, read-only", () => {
    renderDom(<PartnerEpicModal epic={epic} onClose={() => {}} />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Mentor matching");
    expect(text).toContain("In progress");
    expect(text).toContain("Apr 6 to Apr 19");
    expect(text).toContain("Match alumni mentors to students.");
    expect(text).toContain("An alumnus can be matched");
    expect(text).toContain("Backlog");
    expect(document.body.querySelector("input, textarea, select")).toBeNull();
  });

  it("colors the epic's and each story's status", () => {
    renderDom(<PartnerEpicModal epic={epic} onClose={() => {}} />);
    expect(dotOf(document.querySelector("dl"))).toBe("active");
    expect([...document.querySelectorAll("li")].map(dotOf)).toEqual(["active", "unset"]);
  });

  it("renders nothing without an epic and closes from the close button", () => {
    const onClose = vi.fn();
    renderDom(<PartnerEpicModal epic={null} onClose={onClose} />);
    expect(document.body.textContent).not.toContain("Mentor matching");
    renderDom(<PartnerEpicModal epic={epic} onClose={onClose} />);
    document.body.querySelector<HTMLElement>('button[aria-label="Close"]')!.click();
    expect(onClose).toHaveBeenCalled();
  });

  it("leaves the dates out when the epic has none", () => {
    expect(epicDatesLabel({ startsAt: null, endsAt: null })).toBeNull();
    expect(epicDatesLabel({ startsAt: epic.startsAt, endsAt: null })).toBeNull();
  });
});
