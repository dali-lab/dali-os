// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/components/doc/DocEditor", () => ({
  DocEditor: (p: { className?: string; ariaLabel?: string; collab?: { documentName: string } }) =>
    createElement("div", { "data-testid": "notepad", "data-document": p.collab?.documentName, className: p.className, "data-aria-label": p.ariaLabel }),
}));

import { ProfileMentorshipTab } from "../ProfileMentorship";
import type { CurrentPairing, ProfileMentorship } from "~/members/lib/profile-mentorship.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cell = (week: number, state: "submitted" | "missing" | "future", vibe: "Good" | "Ok" | "Bad" | null = null) => ({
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
  mentors: [],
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

const posted: Array<Record<string, unknown>> = [];

async function mount(data: ProfileMentorship) {
  posted.length = 0;
  const Stub = createRoutesStub([
    {
      path: "/api/mentorship/pairs/:id/details",
      action: async ({ request }) => {
        posted.push(await request.json());
        return {};
      },
    },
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
  it.each(["self", "admin", "public"] as const)("underlines the mentor's name on hover in the %s view", async (mode) => {
    await mount(base(mode, { mentors: [pairing("p1", "Jonah")] }));
    expect(container.querySelector('a[href="/members/u-p1"]')?.className).toContain("hover:underline");
  });

  it("darkens a mentee tile on hover instead of clearing its fill", async () => {
    await mount(base("public", { mentees: [pairing("p2", "Sam")] }));
    const tile = container.querySelector('a[href="/members/u-p2"]')!;
    expect(tile.className).toContain("hover:bg-muted");
    expect(tile.className).not.toContain("hover:bg-os-hover");
  });

  it("adds a goal by typing in the checklist and pressing Enter", async () => {
    await mount(base("self", { mentees: [pairing("p2", "Sam")] }));
    const input = container.querySelector<HTMLInputElement>('input[aria-label="New goal"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "Ship the profile page");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(posted).toEqual([{ intent: "add-goal", text: "Ship the profile page" }]);
    expect(input.value).toBe("");
  });

  it("shows a mentee their mentor, 1:1, goals and shared notepad (board 27)", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Jonah")] }));
    expect(text()).toContain("Your mentor");
    expect(text()).toContain("Engineering · P1 · 6 check-ins this term");
    expect(text()).toContain("Next 1:1 · Thu, 4:00 PM");
    expect(text()).toContain("Your goals");
    expect(text()).not.toContain("Only you and Jonah can see these.");
    expect(text()).toContain("Shared with Jonah");
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);
    expect(container.querySelector('[data-testid="notepad"]')).not.toBeNull();
    const setTime = [...container.querySelectorAll("button")].find((b) => /Set a one-on-one time|Reschedule/.test(b.textContent ?? ""))!;
    // A real button, not a text link.
    expect(setTime.className).toContain("dali-btn--secondary");
    expect(text()).toContain("Only lab mentors and Core can read Jonah's weekly check-in notes.");
  });

  it("shows a mentor each mentee's week, then one mentee at a time (board 27b)", async () => {
    await mount(
      base("self", { mentees: [pairing("p2", "Sam", [cell(1, "submitted", "Good"), cell(2, "missing"), cell(3, "future")]), pairing("p3", "Riya")] }),
    );
    expect(text()).toContain("Your mentees");
    expect(text()).not.toContain("check-ins");
    expect(text()).not.toContain("note due");
    expect(text()).not.toContain("No goals yet");
    expect(container.querySelector('input[aria-label="New goal"]')).not.toBeNull();
    const tabs = [...container.querySelectorAll('[role="tab"]')];
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(tabs.map((t) => t.textContent)).toEqual(["Sam", "Riya"]);
    expect([...container.querySelectorAll('a[href^="/members/"]')].map((a) => a.textContent)).toEqual(["Sam Doe", "Riya Doe"]);
    expect(text()).toContain("Sam's goals");
    expect(text()).not.toContain("either of you");
    await act(async () => (tabs[1] as HTMLButtonElement).click());
    expect(text()).toContain("Riya's goals");
  });

  it("gives Core the mentor card and check-ins, with no separate notes list (board 21e)", async () => {
    await mount(base("admin", { mentors: [pairing("p1", "Jonah", [cell(1, "submitted", "Good"), cell(2, "missing"), cell(3, "future")])] }));
    expect(text()).toContain("Mentor");
    expect(text()).toContain("26S check-ins");
    expect(text()).not.toContain("Mentorship notes");
    expect(text()).not.toContain("Weekly notes");
    expect(text()).not.toContain("goals");
  });

  it("shows a lab mentor the current and past pairings only (boards 24, 24b)", async () => {
    await mount(
      base("public", {
        mentors: [pairing("p1", "Jonah")],
        pastMentors: [{ person: person("ava", "Ava"), projectName: "Tuck", termCode: "26W" }],
        mentees: [pairing("p2", "Sam")],
      }),
    );
    expect(text()).toContain("Mentoring Mira since 26W");
    expect(text()).not.toContain("View profile");
    expect(container.querySelector('a[href="/members/u-p1"]')?.textContent).toBe("Jonah Doe");
    expect(text()).toContain("Past mentors");
    expect(text()).toContain("Current mentees · 26S");
    expect(text()).not.toContain("Next 1:1");
    expect(text()).not.toContain("Great pairing session");
  });

  it("titles every card the way the profile's other tabs do, in sentence case", async () => {
    const titles = () => [...container.querySelectorAll("h3")].map((h) => [h.textContent, h.className]);
    const views: Array<[ProfileMentorship, string[]]> = [
      [base("self", { mentors: [pairing("p1", "Jonah")] }), ["Your goals", "Notes with Jonah"]],
      [base("self", { mentees: [pairing("p2", "Sam")] }), ["Your mentees", "Sam's goals", "Notes with Sam"]],
      [base("admin", { mentors: [pairing("p1", "Jonah")] }), ["Mentor", "26S check-ins"]],
      [base("admin", { mentees: [pairing("p2", "Sam")] }), ["26S mentees"]],
      [base("public", { mentees: [pairing("p2", "Sam")] }), ["Current mentees · 26S"]],
    ];
    for (const [data, expected] of views) {
      await mount(data);
      expect(titles().map(([t]) => t)).toEqual(expected);
      for (const [, cls] of titles()) {
        expect(cls).toBe("text-base font-semibold text-foreground");
      }
      act(() => root.unmount());
      container.remove();
    }
    await mount(base("public", {}));
  });

  it("presses a lab mentor's mentee card in and rings it on keyboard focus", async () => {
    await mount(base("public", { mentees: [pairing("p2", "Sam")] }));
    const card = container.querySelector('a[href="/members/u-p2"]')!;
    expect(card.className).toContain("motion-safe:active:scale-[0.98]");
    expect(card.className).toContain("focus-visible:ring-ring");
  });
});

describe("ProfileMentorshipTab on a phone", () => {
  const weeks = [cell(1, "submitted", "Good"), cell(2, "missing"), cell(3, "future")];
  const cellRows = () =>
    [...container.querySelectorAll('a[href^="/mentorship/notes/"]')].map((a) => a.closest("[class*=grid-cols-5]"));

  it("wraps a mentor's check-in weeks into rows of five under each mentee", async () => {
    await mount(base("self", { mentees: [pairing("p2", "Sam", weeks)] }));
    const [row] = cellRows();
    expect(row?.className).toContain("sm:flex");
    expect(row?.parentElement?.className).toContain("flex-col");
  });

  it("keeps the remove-goal button visible and finger-sized on touch screens", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Jonah")] }));
    const remove = container.querySelector('button[aria-label="Remove Lead a workshop"]')!;
    expect(remove.className).toContain("touch:opacity-100");
    expect(remove.className).toContain("touch:p-[14px]");
    expect(container.querySelector<HTMLInputElement>('input[aria-label="New goal"]')?.placeholder).toBe("Add a goal");
  });

  it("lets a mentee's mentor card wrap its 1:1 actions below instead of crushing the name", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Jonah")] }));
    const card = container.querySelector('a[href="/members/u-p1"]')!.closest("section")!;
    expect(card.className).toContain("flex-wrap");
    expect(container.querySelector('a[href="/members/u-p1"]')!.parentElement!.className).toContain("min-w-32");
  });

  it("keeps a lab mentor's mentee cards inside the screen, one column that can shrink", async () => {
    await mount(base("public", { mentees: [pairing("p2", "Maximiliana-Josephine"), pairing("p3", "Sam")] }));
    const grid = container.querySelector('a[href="/members/u-p2"]')!.parentElement!;
    expect(grid.className).toContain("grid-cols-[minmax(0,1fr)]");
    expect(grid.className).toContain("sm:grid-cols-[repeat(2,minmax(0,1fr))]");
  });

  it("wraps Core's view of a mentee's check-ins the same way", async () => {
    await mount(base("admin", { mentors: [pairing("p1", "Jonah", weeks)] }));
    expect(cellRows()[0]).not.toBeNull();
  });
});

describe("ProfileMentorshipTab with a long name", () => {
  const long = (id: string) => {
    const p = pairing(id, "Aleksandra");
    return { ...p, person: { ...p.person, name: "Aleksandra Wolfeschlegelsteinhausenbergerdorff" } };
  };
  const nameLinks = () => [...container.querySelectorAll('a[href^="/members/"]')].filter((a) => a.textContent?.includes("Wolfe"));

  it("wraps the mentor's name in every view instead of running past the card", async () => {
    for (const mode of ["self", "admin", "public"] as const) {
      await mount(base(mode, { mentors: [long("p1")], pastMentors: [{ person: long("p9").person, projectName: "Tuck", termCode: "26W" }] }));
      expect(nameLinks().length).toBeGreaterThan(0);
      for (const a of nameLinks()) expect(a.className).toContain("wrap-anywhere");
      act(() => root.unmount());
      container.remove();
    }
    await mount(base("public", { mentees: [long("p2")] }));
    const mentee = [...container.querySelectorAll("span")].find((s) => s.textContent === "Aleksandra Wolfeschlegelsteinhausenbergerdorff")!;
    expect(mentee.className).toContain("wrap-anywhere");
    expect(mentee.parentElement?.previousElementSibling?.className).toContain("shrink-0");
  });

  it("keeps the mentor's avatar round next to a name that wraps", async () => {
    await mount(base("admin", { mentors: [long("p1")] }));
    const avatar = container.querySelector('[aria-label="Aleksandra Wolfeschlegelsteinhausenbergerdorff"]')!;
    expect(avatar.className).toContain("shrink-0");
  });
});

describe("goals with long text", () => {
  it("wraps a goal with a URL instead of running it under its done date", async () => {
    const url = "Read https://www.nngroup.com/articles/ten-usability-heuristics/";
    await mount(base("self", { mentors: [{ ...pairing("p1", "Noor"), goals: [{ id: "g", text: url, doneAt: "2026-12-15T00:00:00.000Z" }] }] }));
    const goal = [...container.querySelectorAll("span")].find((s) => s.textContent === url)!;
    expect(goal.className).toContain("wrap-anywhere");
    expect(goal.nextElementSibling!.className).toContain("shrink-0");
  });
});

describe("goal list shapes", () => {
  it("draws the add-a-goal marker in the same shape as the goal checkboxes", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    const marker = container.querySelector('input[aria-label="New goal"]')!.previousElementSibling!;
    const box = container.querySelector(".dali-check")!;
    const radius = (c: string) => c.split(/\s+/).filter((k) => k.startsWith("rounded"));
    expect(radius(marker.className)).toEqual(radius(box.className));
  });
});

describe("add a goal", () => {
  it("shows keyboard focus on the add-a-goal row, not just a caret", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    const row = container.querySelector('input[aria-label="New goal"]')!.closest("label")!;
    expect(row.className).toContain("focus-within:bg-os-hover");
  });

  it("makes the whole add-a-goal row a label, so a tap anywhere in it focuses the input", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    const input = container.querySelector('input[aria-label="New goal"]')!;
    const label = input.closest("label")!;
    expect(label.parentElement!.tagName).toBe("LI");
    expect(label.className).toContain("py-3");
  });
});

describe("opening a week's note", () => {
  it("titles the pop-up with the mentee and week before the note loads", async () => {
    const row = { pairId: "p2", menteeId: "u-p2", mentee: { firstName: "Casey", lastName: "Doe" }, cells: [cell(1, "submitted", "Good"), cell(2, "submitted", "Good")] };
    const data = base("self", { mentees: [{ ...pairing("p2", "Casey"), row } as never] });
    const Stub = createRoutesStub([
      { path: "/mentorship/notes/:id", loader: () => new Promise(() => {}) },
      { path: "/", Component: () => createElement(ProfileMentorshipTab, { data, memberFirstName: "Mira", collabToken: "tok", userName: "Mira" }) },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    await act(async () => {
      container.querySelector<HTMLAnchorElement>('a[href="/mentorship/notes/n1"]')!.click();
    });
    // A card beside the row, not a dialog over the whole page.
    expect(document.body.querySelector(".os-modal-card")).toBeNull();
    const card = document.body.querySelector("[data-calendar-popover]")!;
    expect(card.querySelector("h2")!.textContent).toBe("Casey Doe");
    expect(card.textContent).toContain("Week 1");
    // The arrows and the close are one size.
    const buttons = [...card.querySelectorAll<HTMLButtonElement>("button")];
    const names = buttons.map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["No earlier week", "Week 2", "Close"]);
    expect(new Set(buttons.map((b) => b.className.match(/\bp-1\.5\b/)?.[0])).size).toBe(1);
    expect(new Set(buttons.map((b) => b.querySelector("svg")!.getAttribute("class")!.match(/\bh-4 w-4\b/)?.[0])).size).toBe(1);
  });
});

describe("rating a note from the profile", () => {
  it("refreshes the week dots behind the card", async () => {
    const row = { pairId: "p2", menteeId: "u-p2", mentee: { firstName: "Casey", lastName: "Doe" }, cells: [cell(1, "submitted")] };
    const data = base("self", { mentees: [{ ...pairing("p2", "Casey"), row } as never] });
    const note = {
      id: "n1", pageId: "pg", weekOfIso: "2026-10-01T00:00:00Z", weekNumber: 1, contentJson: null, vibe: null, canEdit: true, collabToken: null,
      userName: "Mira", mentor: { id: "m", firstName: "Mira", lastName: "C" }, mentee: { id: "u-p2", firstName: "Casey", lastName: "Doe" },
      projectName: "P", termCode: "26S", domainDisplay: "Eng",
    };
    const loader = vi.fn(async () => null);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({}) })));
    const Stub = createRoutesStub([
      { path: "/mentorship/notes/:id", loader: () => note },
      { path: "/", loader, Component: () => createElement(ProfileMentorshipTab, { data, memberFirstName: "Mira", collabToken: "tok", userName: "Mira" }) },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    await vi.waitFor(() => expect(container.querySelector('a[href="/mentorship/notes/n1"]')).not.toBeNull());
    await act(async () => container.querySelector<HTMLAnchorElement>('a[href="/mentorship/notes/n1"]')!.click());
    const good = () => [...document.body.querySelectorAll<HTMLButtonElement>('[aria-label="Vibe"] button')].find((b) => b.textContent === "Excellent")!;
    await vi.waitFor(() => expect(good()).toBeDefined());
    const before = loader.mock.calls.length;
    await act(async () => good().click());
    await vi.waitFor(() => expect(loader.mock.calls.length).toBeGreaterThan(before));
    vi.unstubAllGlobals();
  });
});

describe("touch targets", () => {
  it("grows the mentee name links to 44px on touch screens", async () => {
    await mount(base("self", { mentees: [pairing("p2", "Casey")] }));
    const link = container.querySelector('a[href="/members/u-p2"]')!;
    expect(link.className).toContain("touch:before:-inset-y-[13px]");
    expect(link.className).not.toContain("truncate");
    expect(link.querySelector("span")!.className).toContain("truncate");
  });
});

describe("your mentor card", () => {
  it("links the mentor's name only across the name, underlined on hover like the other names", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    const link = container.querySelector('a[href="/members/u-p1"]')!;
    expect(link.className).toContain("self-start");
    expect(link.className).toContain("hover:underline");
  });
});

describe("mentor's own view", () => {
  it("shows the mentor each mentee's 1:1 time", async () => {
    await mount(base("self", { mentees: [pairing("p2", "Casey"), pairing("p3", "Marcus")] }));
    expect(text().match(/Thu, 4:00 PM/g)).toHaveLength(2);
  });

  it("ends the mentees card at the check-ins and gives goals and notes their own cards, one level deep", async () => {
    await mount(base("self", { mentees: [pairing("p2", "Casey"), pairing("p3", "Marcus")] }));
    const sections = [...container.querySelectorAll("section")];
    const titles = sections.map((sec) => sec.querySelector("h3")?.textContent);
    expect(titles).toEqual(["Your mentees", "Casey's goals", "Notes with Casey"]);
    for (const sec of sections) expect(sec.querySelector("section, .rounded-os-item.bg-os-well")).toBeNull();
    expect(container.querySelector('[aria-label="Mentees"]')!.closest("section")).toBeNull();
  });

  it("drops the mentee switcher when there is only one mentee", async () => {
    await mount(base("self", { mentees: [pairing("p2", "Casey")] }));
    expect(container.querySelector('[aria-label="Mentees"]')).toBeNull();
  });
});

describe("shared notepad", () => {
  it("starts three lines tall and grows with the notes", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    const pad = container.querySelector('[data-testid="notepad"]')!;
    expect(pad.className).toContain("min-h-24");
    expect(pad.className).not.toContain("min-h-[160px]");
  });

  it("shows keyboard focus on the notepad the way the add-a-goal row does", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    const frame = container.querySelector('[data-testid="notepad-frame"]')!;
    expect(frame.contains(container.querySelector('[data-testid="notepad"]'))).toBe(true);
    expect(frame.className).toContain("focus-within:bg-os-hover");
  });

  it("sets the notes at the goals' text size, reaching into the editor", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    expect(container.querySelector('[data-testid="notepad-frame"]')!.className).toContain("doc-canvas--small");
  });

  it("names the notepad for screen readers by who the notes are with", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    expect(container.querySelector('[data-testid="notepad"]')!.getAttribute("data-aria-label")).toBe("Notes with Noor");
  });
});

describe("1:1 pill", () => {
  it("is a plain label, not a warning", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")] }));
    const pill = [...container.querySelectorAll("span")].find((s) => s.textContent?.startsWith("Next 1:1"))!;
    expect(pill.className).toContain("bg-os-tag");
    expect(pill.className).not.toContain("os-tone");
  });

  it("names the zone a 1:1 was set in when it isn't the viewer's", async () => {
    const far = { ...pairing("p1", "Noor"), oneOnOne: { weekday: 3, minute: 1410, timeZone: "Pacific/Kiritimati" } };
    await mount(base("self", { mentors: [far] }));
    expect(text()).toMatch(/Next 1:1 · Wed, 11:30 PM GMT\+14/);
  });
});

describe("ProfileMentorshipTab with mentees", () => {
  it("shows a mentor who also has a mentor both sides, in their own view and Core's", async () => {
    const both = { mentors: [pairing("p1", "Noor")], mentees: [pairing("p2", "Sam")] };
    await mount(base("self", both));
    expect(text()).toContain("Your mentor");
    expect(text()).toContain("Your mentees");
    act(() => root.unmount());
    container.remove();
    await mount(base("admin", both));
    expect([...container.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Mentor", "26S check-ins", "26S mentees"]);
  });

  it.each(["self", "admin", "public"] as const)("shows every current mentor in the %s view", async (mode) => {
    await mount(base(mode, { mentors: [pairing("p1", "Noor"), pairing("p4", "Ava")] }));
    expect(container.querySelector('a[href="/members/u-p1"]')).not.toBeNull();
    expect(container.querySelector('a[href="/members/u-p4"]')).not.toBeNull();
  });
});

describe("switching mentees", () => {
  const withoutPads = () => base("self", { mentees: ["Sam", "Riya"].map((n, i) => ({ ...pairing(`p${i + 2}`, n), sharedPageId: null })) });
  const pad = () => container.querySelector('[data-testid="notepad"]');
  const switchTo = (name: string) =>
    act(async () => [...container.querySelectorAll<HTMLElement>('[aria-label="Mentees"] button')].find((b) => b.textContent === name)!.click());

  it("never opens the previous mentee's notepad while the next one is being made", async () => {
    let finishRiya!: () => void;
    const riya = new Promise<void>((r) => (finishRiya = r));
    const data = withoutPads();
    const Stub = createRoutesStub([
      {
        path: "/api/mentorship/pairs/:id/details",
        action: async ({ params }) => {
          if (params.id === "p3") await riya;
          return { pageId: `page-${params.id}` };
        },
      },
      { path: "/", Component: () => createElement(ProfileMentorshipTab, { data, memberFirstName: "Mira", collabToken: "tok", userName: "Mira" }) },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
    await vi.waitFor(() => expect(pad()?.getAttribute("data-document")).toBe("doc:page-p2:body"));
    await switchTo("Riya");
    expect(text()).toContain("Notes with Riya");
    expect(pad()).toBeNull();
    await act(async () => finishRiya());
    await vi.waitFor(() => expect(pad()?.getAttribute("data-document")).toBe("doc:page-p3:body"));
  });

  it("drops a half-typed goal instead of carrying it to the next mentee", async () => {
    await mount(base("self", { mentees: [pairing("p2", "Sam"), pairing("p3", "Riya")] }));
    const input = () => container.querySelector<HTMLInputElement>('input[aria-label="New goal"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), "For Sam");
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input().value).toBe("For Sam");
    await switchTo("Riya");
    expect(input().value).toBe("");
  });
});

describe("who can read what", () => {
  it("says Core can open the notepad, and that weekly check-ins go to lab mentors and Core", async () => {
    await mount(base("self", { mentors: [pairing("p1", "Noor")], mentees: [pairing("p2", "Sam")] }));
    expect(text()).toContain("Shared with Noor and Core");
    expect(text()).toContain("Shared with Sam and Core");
    expect(text()).toContain("Only lab mentors and Core can read Noor's weekly check-in notes.");
    expect(text()).not.toContain("Core only");
  });
});

describe("Core viewing a mentor", () => {
  it("lists each mentee once, with their check-ins on the same row", async () => {
    await mount(base("admin", { mentees: [pairing("p2", "Casey", [cell(1, "submitted", "Good")]), pairing("p3", "Marcus")] }));
    expect(container.querySelectorAll('a[href="/members/u-p2"]')).toHaveLength(1);
    expect(container.querySelectorAll("section")[0].querySelector("h3")!.textContent).toBe("26S mentees");
    const row = container.querySelector('a[href="/members/u-p2"]')!.closest(".border-b")!;
    expect(row.querySelector('a[aria-label^="Casey, week 1"]')).not.toBeNull();
    // Nothing sits under the grid for a switcher to switch.
    expect(container.querySelector('[aria-label="Mentees"]')).toBeNull();
  });
});

describe("past pairings", () => {
  it.each(["self", "admin", "public"] as const)("lists them in the %s view when nobody is paired this term", async (mode) => {
    await mount(
      base(mode, {
        termCode: null,
        pastMentors: [{ person: person("ava", "Ava"), projectName: "Tuck", termCode: "26W" }],
        pastMentees: [{ person: person("sam", "Sam"), projectName: "Tuck", termCode: "25F" }],
      }),
    );
    expect(text()).toContain("Past mentors");
    expect(text()).toContain("Ava Doe");
    expect(text()).toContain("Past mentees");
    expect(text()).toContain("Sam Doe");
  });

  it("stacks role and project under the name on phones and shows the full text on hover", async () => {
    await mount(base("public", { pastMentors: [{ person: person("ava", "Ava"), projectName: "Tuck", termCode: "26W" }] }));
    const role = [...container.querySelectorAll("span")].find((s) => s.textContent?.includes("· Tuck"))!;
    expect(role.getAttribute("title")).toBe(role.textContent);
    expect(role.parentElement!.className).toContain("flex-col sm:flex-row");
  });
});

describe("mentee switcher", () => {
  it("sits with the cards it switches", async () => {
    for (const mode of ["self"] as const) {
      await mount(base(mode, { mentees: [pairing("p2", "Casey"), pairing("p3", "Marcus")] }));
      const toggle = container.querySelector('[aria-label="Mentees"]')!;
      const group = toggle.closest<HTMLElement>("[data-testid=mentee-cards]")!;
      expect(group.className).toContain("gap-2");
      expect(group.querySelector("section h3")!.textContent).toMatch(/^Casey's goals$/);
      act(() => root.unmount());
      container.remove();
    }
    await mount(base("public", {}));
  });


  it("tells apart two mentees with one first name", async () => {
    const sam2 = { ...pairing("p4", "Sam"), person: { ...person("u-p4", "Sam"), name: "Sam Lee" } };
    await mount(base("self", { mentees: [pairing("p2", "Sam"), sam2, pairing("p3", "Casey")] }));
    const tabs = container.querySelector('[aria-label="Mentees"]')!;
    expect([...tabs.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Sam D.", "Sam L.", "Casey"]);
  });
});
