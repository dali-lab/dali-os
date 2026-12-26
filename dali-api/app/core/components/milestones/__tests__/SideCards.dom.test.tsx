// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { SideCards } from "../SideCards";
import type { MilestonesPageData } from "../MilestonesPage";
import type { MilestoneItem } from "~/core/lib/milestones";

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

const item = (id: string, week: number, title: string): MilestoneItem => ({
  id,
  week,
  kind: "Milestone",
  title,
  notes: null,
  position: 0,
  showOnProjects: false,
  owners: [],
  groups: [],
  projects: [],
  dueOn: null,
  notesDoc: null,
  checklist: [],
});

function render(week: number, page: Partial<MilestonesPageData> = {}) {
  const onSelect = vi.fn();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const items = [item("a", 7, "Usability testing"), item("b", 8, "Code freeze")];
  act(() =>
    root!.render(
      <MemoryRouter>
        <SideCards page={page as MilestonesPageData} week={week} items={items} onSelect={onSelect} />
      </MemoryRouter>,
    ),
  );
  return onSelect;
}

const notes = [
  { id: "n1", title: "Core sync note", meetingTitle: "Core sync", occurredMs: Date.UTC(2026, 11, 14, 19), week: 6 },
  { id: "n2", title: "Retro note", meetingTitle: "Core retro", occurredMs: Date.UTC(2026, 11, 21, 19), week: 7 },
];

describe("SideCards", () => {
  it("puts Core meeting notes first and last term at the bottom", () => {
    render(6);
    const cards = [...document.querySelectorAll("aside > section")];
    expect(cards[0]!.hasAttribute("data-meeting-notes")).toBe(true);
    expect(cards[cards.length - 1]!.hasAttribute("data-last-term")).toBe(true);
  });

  it("opens an upcoming week when it's clicked", () => {
    const onSelect = render(6);
    const weeks = [...document.querySelectorAll<HTMLButtonElement>("[data-next-week]")];
    expect(weeks.map((w) => w.textContent)).toEqual(["Week 7Usability testing", "Week 8Code freeze"]);
    act(() => weeks[1]!.click());
    expect(onSelect).toHaveBeenCalledWith(8);
  });

  it("links the week's Core meeting notes", () => {
    render(6, { meetingNotes: notes });
    const links = [...document.querySelectorAll<HTMLAnchorElement>("[data-meeting-notes] a")];
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("/documents/n1");
    expect(links[0]!.textContent).toBe("Core syncMon, Dec 14");
  });

  it("dates an evening meeting by the day it was held", () => {
    render(6, { meetingNotes: [{ ...notes[0]!, occurredMs: Date.parse("2027-01-12T00:30:00Z") }] });
    expect(document.querySelector("[data-meeting-notes] a")!.textContent).toBe("Core syncMon, Jan 11");
  });

  it("names the week and the term it came from under last term", () => {
    render(4, {
      previousTerm: { code: "26W", label: "Winter 2026" },
      previousTermItems: [{ ...item("p", 4, "Midterm surveys sent") }],
    });
    expect(document.querySelector("[data-last-term]")!.textContent).toBe("Same week last termWeek 4, 26WMidterm surveys sent");
  });

  it("says when a week has no Core meeting notes", () => {
    render(5, { meetingNotes: notes });
    expect(document.querySelector("[data-meeting-notes]")!.textContent).toContain("No Core meeting notes this week.");
  });
});
