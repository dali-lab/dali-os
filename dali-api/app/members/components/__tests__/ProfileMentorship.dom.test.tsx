// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/components/doc/DocEditor", () => ({ DocEditor: () => createElement("div", { "data-testid": "notepad" }) }));

import { ProfileMentorshipTab, mentorshipNotesDue } from "../ProfileMentorship";
import type { CurrentPairing, ProfileMentorship } from "~/members/lib/profile-mentorship.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cell = (week: number, state: "submitted" | "missing" | "future", vibe: "Good" | null = null) => ({
  week,
  weekOfIso: `2026-10-0${week}T00:00:00.000Z`,
  state,
  noteId: state === "submitted" ? `n${week}` : null,
  vibe,
  canCreate: false,
});
const person = (id: string, first: string) => ({ id, firstName: first, name: `${first} Doe`, photoUrl: null, role: "Engineering · P1", slackUrl: null });
const pairing = (id: string, first: string, cells: ReturnType<typeof cell>[] = []): CurrentPairing => ({
  pairId: id,
  person: person(`u-${id}`, first),
  projectName: "DALI OS",
  sinceTermCode: "26W",
  oneOnOne: { weekday: 4, minute: 960, timeZone: "UTC" },
  checkIns: 6,
  row: { pairId: id, menteeId: `u-${id}`, projectId: "pr", domainId: "d", cells } as never,
  notes: [{ id: "n1", weekOfIso: "2026-11-18T00:00:00.000Z", vibe: "Good", text: "Great pairing session" }],
  goals: [{ id: "g1", text: "Lead a workshop", doneAt: "2026-04-08T00:00:00.000Z" }],
  sharedPageId: "page1",
});
const base = (mode: ProfileMentorship["mode"], over: Partial<ProfileMentorship> = {}): ProfileMentorship => ({
  mode,
  termId: "t",
  termCode: "26S",
  currentWeek: 2,
  weekCount: 3,
  mentor: null,
  mentees: [],
  pastMentors: [],
  pastMentees: [],
  ...over,
});

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(data: ProfileMentorship) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement(ProfileMentorshipTab, { data, memberFirstName: "Mira", collabToken: "tok", userName: "Mira" }),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

const text = () => container.textContent ?? "";

describe("ProfileMentorshipTab", () => {
  it("shows a mentee their mentor, 1:1, goals and shared notepad (board 27)", async () => {
    await mount(base("self", { mentor: pairing("p1", "Jonah") }));
    expect(text()).toContain("Your mentor");
    expect(text()).toContain("Engineering · P1 · 6 check-ins this term");
    expect(text()).toContain("Next 1:1 · Thu, 4:00 PM");
    expect(text()).toContain("Your 26S goals");
    expect(text()).toContain("Only you and Jonah can see these.");
    expect(container.querySelector('[role="checkbox"]')?.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector('[data-testid="notepad"]')).not.toBeNull();
    expect(text()).toContain("Notes from your 1:1s are shared between Jonah and Core only.");
  });

  it("shows a mentor each mentee's week, then one mentee at a time (board 27b)", async () => {
    await mount(
      base("self", { mentees: [pairing("p2", "Sam", [cell(1, "submitted", "Good"), cell(2, "missing"), cell(3, "future")]), pairing("p3", "Riya")] }),
    );
    expect(text()).toContain("Your mentees · 26S check-ins");
    expect(text()).toContain("Wk 2 note due");
    const tabs = [...container.querySelectorAll('[role="tab"]')];
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(text()).toContain("Sam's goals");
    await act(async () => (tabs[1] as HTMLButtonElement).click());
    expect(text()).toContain("Riya's goals");
  });

  it("gives Core the mentor card, check-ins and notes list (board 21e)", async () => {
    await mount(base("admin", { mentor: pairing("p1", "Jonah", [cell(1, "submitted", "Good"), cell(2, "missing"), cell(3, "future")]) }));
    expect(text()).toContain("Mentor");
    expect(text()).toContain("26S check-ins");
    expect(text()).toContain("1 of 3 weeks");
    expect(text()).toContain("Mentorship notes");
    expect(text()).toContain("Great pairing session");
    expect(text()).not.toContain("goals");
  });

  it("shows a lab mentor the current and past pairings only (boards 24, 24b)", async () => {
    await mount(
      base("public", {
        mentor: pairing("p1", "Jonah"),
        pastMentors: [{ person: person("ava", "Ava"), projectName: "Tuck", termCode: "26W" }],
        mentees: [pairing("p2", "Sam")],
      }),
    );
    expect(text()).toContain("Mentoring Mira since 26W");
    expect(text()).toContain("Past mentors");
    expect(text()).toContain("Current mentees · 26S");
    expect(text()).not.toContain("Next 1:1");
    expect(text()).not.toContain("Great pairing session");
  });
});

describe("mentorshipNotesDue", () => {
  const due = pairing("p2", "Sam", [cell(1, "missing"), cell(2, "missing"), cell(3, "future")]);
  it("counts a mentor's own unwritten weeks on their profile", () => {
    expect(mentorshipNotesDue(base("self", { mentees: [due] }))).toBe(2);
  });
  it("leaves the mentor's notes about you out of your own count", () => {
    expect(mentorshipNotesDue(base("self", { mentor: due }))).toBe(0);
  });
  it("counts both sides for Core and nothing for the public view", () => {
    expect(mentorshipNotesDue(base("admin", { mentor: due, mentees: [due] }))).toBe(4);
    expect(mentorshipNotesDue(base("public", { mentor: due }))).toBe(0);
  });
});
