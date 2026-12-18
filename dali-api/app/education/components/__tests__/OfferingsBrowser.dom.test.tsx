// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("~/components/TermFilter", () => ({ TermFilter: () => null }));
const view = vi.hoisted(() => ({ current: "card" }));
vi.mock("~/components/ViewToggle", () => ({
  ViewToggle: () => null,
  useViewPreference: () => [view.current, () => {}],
}));

import { OfferingsBrowser, whenLabel, type BrowseOffering } from "../OfferingsBrowser";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const offering = (id: string, over: Partial<BrowseOffering> = {}): BrowseOffering => ({
  id,
  title: `Course ${id}`,
  type: "Workshop",
  coverSrc: null,
  termCode: null,
  startsAt: "2026-11-18T22:00:00Z",
  endsAt: "2026-11-18T23:00:00Z",
  sessionCount: 1,
  locations: ["DALI Lab"],
  signUpsOpen: true,
  signedUp: false,
  canManage: false,
  ...over,
});

function mount(
  offerings: BrowseOffering[],
  base: "/education" | "/portal/education" = "/education",
  selectedTerm = "t",
) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () =>
        createElement(OfferingsBrowser, { offerings, terms: [], selectedTerm, defaultTerm: "upcoming", base }),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  view.current = "card";
});

const actionFor = (id: string) =>
  [...container.querySelectorAll("article")]
    .find((a) => a.textContent?.includes(`Course ${id}`))
    ?.querySelector("a[class*=dali-btn], span[class*=dali-btn]");

describe("OfferingsBrowser", () => {
  it("shows Manage, Signed up, Sign up or View depending on the viewer", () => {
    mount([
      offering("m", { canManage: true }),
      offering("s", { signedUp: true }),
      offering("o"),
      offering("c", { signUpsOpen: false }),
    ]);
    expect(actionFor("m")?.textContent).toBe("Manage");
    expect(actionFor("m")?.getAttribute("href")).toBe("/education/manage/m");
    expect(actionFor("s")?.textContent).toContain("Signed up");
    expect(actionFor("o")?.textContent).toBe("Sign up");
    expect(actionFor("o")?.getAttribute("href")).toBe("/education/o");
    expect(actionFor("c")?.textContent).toBe("View");
  });

  it("tags each card with its term, and none without one", () => {
    mount([offering("f", { termCode: "25F" }), offering("n")]);
    const card = (id: string) => [...container.querySelectorAll("article")].find((a) => a.textContent?.includes(`Course ${id}`))!;
    expect([...card("f").querySelectorAll("span")].some((s) => s.textContent === "25F")).toBe(true);
    expect(card("n").textContent).not.toMatch(/\d{2}[WSXF]\b/);
  });

  it("leads the table's detail line with the term", () => {
    view.current = "list";
    mount([offering("f", { termCode: "25F" }), offering("n")]);
    const details = [...container.querySelectorAll("tbody p")].map((p) => p.textContent);
    expect(details).toEqual(["25F · Workshop · 1 session · DALI Lab", "Workshop · 1 session · DALI Lab"]);
  });

  it("marks sign-ups open or closed on each card", () => {
    mount([offering("o"), offering("c", { signUpsOpen: false })]);
    const text = container.textContent ?? "";
    expect(text).toContain("Sign-ups open");
    expect(text).toContain("Sign-ups closed");
    const eyebrows = [...container.querySelectorAll('[data-testid="signup-eyebrow"]')];
    expect(eyebrows[0].className).toContain("text-os-green");
    expect(eyebrows[0].querySelector('[data-testid="signup-pulse"]')?.className).toContain("motion-safe:animate-ping");
    expect(eyebrows[1].className).toContain("text-os-grey");
    expect(eyebrows[1].querySelector('[data-testid="signup-pulse"]')).toBeNull();
    expect(container.querySelector("article span.rounded-full.bg-os-bg\\/85")).toBeNull();
  });

  it("uses a squared type pill and tints each card with its icon color", () => {
    mount([offering("w")]);
    expect(container.querySelector('[data-testid="type-pill"]')?.className).toContain("rounded-os-item");
    expect(container.querySelector("article")?.className).toContain("bg-accent-coral/10");
  });

  it("keeps a long title and a long location readable: title attribute, truncating pill", () => {
    const title = "Advanced Interaction Design Systems for Cross-Functional Teams: From Tokens to Production Components";
    const place = "Rockefeller Center for Public Policy and the Social Sciences, Room 003";
    mount([offering("l", { title, locations: [place], sessionCount: 1 })]);
    const link = container.querySelector("article a[title]") as HTMLElement;
    expect(link.getAttribute("title")).toBe(title);
    expect(link.className).toContain("truncate");
    const wrap = container.querySelector(`article span[title="${place}"]`) as HTMLElement;
    expect(wrap.className).toContain("max-w-full");
    expect(wrap.querySelector(".truncate")?.textContent).toBe(place);
  });

  it("links into the portal when used there", () => {
    mount([offering("o")], "/portal/education");
    expect(actionFor("o")?.getAttribute("href")).toBe("/portal/education/o");
  });

  it("filters by course name", () => {
    mount([offering("react", { title: "Intro to React" }), offering("figma", { title: "Figma Basics" })]);
    const input = container.querySelector("input") as HTMLInputElement;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "react");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelectorAll("article")).toHaveLength(1);
    expect(container.textContent).toContain("Intro to React");
  });

  it("says when a term has no offerings", () => {
    mount([]);
    expect(container.textContent).toContain("No offerings this term");
  });

  it("says when nothing is coming up in the default view", () => {
    mount([], "/education", "upcoming");
    expect(container.textContent).toContain("No upcoming offerings");
  });
});

describe("whenLabel", () => {
  it("shows a date and time for one session and a range for a series", () => {
    expect(whenLabel({ startsAt: "2026-11-18T22:00:00Z", endsAt: "2026-11-18T23:00:00Z", sessionCount: 1 }, "UTC")).toBe(
      "Nov 18 · 10:00 PM",
    );
    expect(whenLabel({ startsAt: "2026-09-30T20:00:00Z", endsAt: "2026-10-16T20:00:00Z", sessionCount: 6 }, "UTC")).toBe(
      "Sep 30 to Oct 16",
    );
    expect(whenLabel({ startsAt: null, endsAt: null, sessionCount: 0 }, "UTC")).toBe("Dates TBD");
  });
});
