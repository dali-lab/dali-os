// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";

// The hub route module pulls the server stack in at import time; the component
// under test needs none of it.
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isLabMentor: vi.fn(),
  currentTermPhase: vi.fn(),
}));

import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import MentorshipHub from "../mentorship";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

function mount(data: {
  isCore: boolean;
  warningsEnabled?: boolean;
  phase: "in-term" | "break" | "no-terms";
  termId: string | null;
  behindCount: number;
  nextTermStartIso?: string;
  nextTermCode?: string;
  breakLabel?: string;
}) {
  const Stub = createRoutesStub([
    {
      path: "/mentorship",
      loader: () => ({
        termCode: "26F",
        grid: { weeks: [], currentWeek: null, mentors: [], termSelected: true },
        breakLabel: null,
        nextTermCode: null,
        nextTermStartIso: null,
        ...data,
      }),
      Component: MentorshipHub,
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(createElement(Stub, { initialEntries: ["/mentorship"] })),
  );
}

function notesLink(): HTMLAnchorElement | null {
  return container.querySelector('a[href^="/mentorship/browse?"]');
}

const tabs = () =>
  [...container.querySelectorAll('nav[aria-label="Mentorship"] a, [role="tablist"][aria-label="Mentorship"] a')].map((a) => a.getAttribute("href"));

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("mentorship hub notes link", () => {
  it("gives a plain mentor the Notes tab, with no warning and no Warnings tab", async () => {
    mount({ isCore: false, phase: "in-term", termId: "t1", behindCount: 0 });
    await act(async () => {});

    expect(tabs()).toEqual(["/mentorship", "/mentorship/browse"]);
    expect(notesLink()).toBeNull();
    expect(container.textContent).not.toContain("behind on notes");
  });

  it("keeps the warning for Core when mentors are behind", async () => {
    mount({ isCore: true, phase: "in-term", termId: "t1", behindCount: 31 });
    await act(async () => {});

    expect(notesLink()?.getAttribute("href")).toBe(
      "/mentorship/browse?term=t1&status=unfilled",
    );
    expect(container.textContent).toContain("31");
    expect(container.textContent).toContain("behind on notes");
  });

  it("drops the warning for Core when nobody is behind", async () => {
    mount({ isCore: true, phase: "in-term", termId: "t1", behindCount: 0 });
    await act(async () => {});

    expect(notesLink()).toBeNull();
    expect(container.textContent).not.toContain("behind on notes");
  });

  it.each([
    [true, true, true],
    [true, false, false],
    [false, true, false],
  ])("shows the Warnings tab only to Core with warnings on (core %s, on %s)", async (isCore, warningsEnabled, shown) => {
    mount({ isCore, warningsEnabled, phase: "in-term", termId: "t1", behindCount: 0 });
    await act(async () => {});

    expect(tabs().includes("/mentorship/warnings")).toBe(shown);
  });

  it("offers no link when there is no term to browse", async () => {
    mount({ isCore: false, phase: "no-terms", termId: null, behindCount: 0 });
    await act(async () => {});

    expect(notesLink()).toBeNull();
  });

  it("pictures a mentor with no mentees this term", async () => {
    mount({ isCore: false, phase: "in-term", termId: "t1", behindCount: 0 });
    await act(async () => {});

    expect(container.querySelector('[data-empty-state-art="pairs"]')).not.toBeNull();
    expect(container.textContent).toContain("No mentees this term");
  });

  it("names the day next term starts, not the evening before", async () => {
    mount({
      isCore: false, phase: "break", termId: null, behindCount: 0,
      breakLabel: "Winter break", nextTermCode: "27W", nextTermStartIso: "2027-01-04T00:00:00.000Z",
    });
    await act(async () => {});

    expect(container.textContent).toContain("Jan 4");
  });
});
