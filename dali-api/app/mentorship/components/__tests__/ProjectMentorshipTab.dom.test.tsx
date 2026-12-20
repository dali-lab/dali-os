// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ProjectMentorshipTab } from "../ProjectMentorshipTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let pairsRequests: string[];

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  pairsRequests = [];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const person = (id: string, firstName: string) => ({ id, firstName, lastName: "Lovelace" });

async function mount(
  props: Partial<Parameters<typeof ProjectMentorshipTab>[0]> = {},
  result: object = { grid: { mentors: [] }, termForms: null },
) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(ProjectMentorshipTab, {
          projectId: "p1",
          currentTermId: "t26w",
          currentTermCode: "26W",
          canOpenStaffing: false,
          ...props,
        }),
    },
    {
      path: "/api/mentorship/pairs",
      loader: ({ request }) => {
        pairsRequests.push(new URL(request.url).search);
        return result;
      },
    },
  ]);
  await act(async () => root.render(createElement(Stub)));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("ProjectMentorshipTab", () => {
  it("loads this project's pairs for the current term", async () => {
    await mount();
    expect(pairsRequests).toEqual(["?projectId=p1&termId=t26w&view=grid"]);
  });

  it("does not present a failed request as an empty project", async () => {
    await mount({}, { error: "Forbidden" });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Couldn’t load mentorship notes");
    expect(container.textContent).not.toContain("Open staffing");
  });

  it("explains when pairings appear, naming the term", async () => {
    await mount();
    expect(container.querySelector('[data-empty-state-art="pairs"]')).not.toBeNull();
    expect(container.textContent).toContain("No mentors paired yet");
    expect(container.textContent).toContain("when staffing for 26W is finalized");
  });

  it("drops the term from the copy when there is no current term", async () => {
    await mount({ currentTermId: null, currentTermCode: null });
    expect(pairsRequests).toEqual(["?projectId=p1"]);
    expect(container.textContent).toContain("when staffing is finalized");
  });

  it("hides the staffing link from viewers who can't open staffing", async () => {
    await mount({ canOpenStaffing: false });
    expect(container.textContent).not.toContain("Open staffing");
  });

  it("links staffing viewers to the board filtered to this project and term", async () => {
    await mount({ canOpenStaffing: true });
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Open staffing");
    expect(link?.getAttribute("href")).toBe("/core/staffing?project=p1&term=t26w");
  });

  it("links to the board without a term when there is no current term", async () => {
    await mount({ canOpenStaffing: true, currentTermId: null, currentTermCode: null });
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Open staffing");
    expect(link?.getAttribute("href")).toBe("/core/staffing?project=p1");
  });

  it("lists pairings instead of the empty state once there are any", async () => {
    await mount({ currentTermId: null, currentTermCode: null }, { pairs: [
      {
        id: "pair1",
        manual: false,
        mentor: person("m1", "Grace"),
        mentee: person("e1", "Ada"),
        domain: { id: "d1", code: "ENG", displayName: "Engineering" },
        term: { id: "t26w", code: "26W" },
      },
    ] });
    expect(container.querySelector("a")?.href).toContain("term=t26w");
    expect(container.textContent).toContain("Ada Lovelace");
    expect(container.textContent).toContain("Mentor: Grace Lovelace");
    expect(container.textContent).not.toContain("No mentors paired yet");
    expect(container.textContent).not.toContain("Open staffing");
  });

  it("opens the weekly grid in the tab with a link to project-filtered notes", async () => {
    await mount({}, {
      grid: {
        weeks: [1, 2], currentWeek: 1, termSelected: true,
        mentors: [{
          mentor: person("m1", "Grace"),
          rows: [{
            key: "pair1", menteeId: "e1", mentee: person("e1", "Ada"),
            projectName: "Lab", domainCode: "ENG", domainId: "d1",
            cells: [
              { week: 1, state: "submitted", noteId: "n1", vibe: "Good" },
              { week: 2, state: "future", canCreate: false },
            ],
          }],
        }],
      }, termForms: null,
    });
    expect(container.querySelector("button[aria-expanded=true]")?.textContent).toContain("Grace");
    expect(container.querySelector('a[href="/mentorship/notes/n1"]')?.getAttribute("aria-label"))
      .toBe("Open note for Ada Lovelace, week 1. Excellent");
    expect(container.textContent).toContain("Week 2, not yet due");
    expect(container.querySelector('a[href^="/mentorship/browse"]')?.getAttribute("href"))
      .toBe("/mentorship/browse?projectId=p1&term=t26w");
  });
});
