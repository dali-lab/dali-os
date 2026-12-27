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
  { pairs = [], mentors = [], termForms = null, error }: { pairs?: unknown[]; mentors?: unknown[]; termForms?: object | null; error?: string } = {},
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
        if (error) return Response.json({ error }, { status: 403 });
        if (new URL(request.url).searchParams.get("view") !== "grid") return { pairs };
        return { grid: { weeks: [1, 2], currentWeek: 2, termSelected: true, mentors }, termForms };
      },
    },
  ]);
  await act(async () => root.render(createElement(Stub)));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

const cell = { week: 1, weekOfIso: "2026-01-05", state: "missing", noteId: null, vibe: null, due: true, canCreate: false };
const group = {
  mentor: { ...person("m1", "Grace"), photoUrl: null },
  rows: [
    {
      key: "r1", pairId: "pair1", manual: false, mentee: { ...person("e1", "Ada"), photoUrl: null }, menteeId: "e1",
      projectId: "p1", domainId: "d1", projectName: "Atlas", domainCode: "ENG", cells: [cell, { ...cell, week: 2 }],
    },
  ],
};

describe("ProjectMentorshipTab", () => {
  it("shows each pairing's weekly notes and links to the project's notes", async () => {
    await mount({ canOpenStaffing: true }, { mentors: [group] });
    expect(container.textContent).toContain("Grace Lovelace");
    expect(container.textContent).toContain("Ada Lovelace");
    expect(container.querySelectorAll("[role=table] [role=row] [role=cell]").length).toBe(3);
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "View project notes");
    expect(link?.getAttribute("href")).toBe("/mentorship/browse?projectId=p1&term=t26w");
    expect(container.textContent).not.toContain("No mentors paired yet");
  });

  it("offers another try when it can't load", async () => {
    await mount({}, { error: "Forbidden" });
    expect(container.querySelector("[role=alert]")!.textContent).toContain("Couldn't load mentorship");
    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Try again")!.click());
    expect(pairsRequests).toHaveLength(2);
  });

  it("loads this project's grid for the current term", async () => {
    await mount();
    expect(pairsRequests).toEqual(["?projectId=p1&termId=t26w&view=grid"]);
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

  it("lists pairings between terms, when there are no weeks to show", async () => {
    await mount({ canOpenStaffing: true, currentTermId: null, currentTermCode: null }, { pairs: [
      {
        id: "pair1",
        manual: false,
        mentor: person("m1", "Grace"),
        mentee: person("e1", "Ada"),
        domain: { id: "d1", code: "ENG", displayName: "Engineering" },
        term: { id: "t26w", code: "26W" },
      },
    ] });
    expect(container.textContent).toContain("Ada Lovelace");
    expect(container.textContent).toContain("Mentor: Grace Lovelace");
    expect(container.querySelector("h2")!.textContent).toBe("Engineering (ENG)");
    expect(container.textContent).not.toContain("No mentors paired yet");
    expect(container.textContent).not.toContain("Open staffing");
  });
});
