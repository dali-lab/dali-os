// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("~/components/TermPicker", () => ({ TermPicker: () => null }));
const view = vi.hoisted(() => ({ current: "card" }));
vi.mock("~/components/ViewToggle", () => ({
  ViewToggle: () => null,
  useViewPreference: () => [view.current, () => {}],
}));

import { OfferingsBrowser, whenLabel, type BrowseOffering } from "../OfferingsBrowser";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const offering = (id: string, over: Partial<BrowseOffering> = {}): BrowseOffering => ({
  id,
  title: `Course ${id}`,
  type: "Workshop",
  coverSrc: null,
  iconEmoji: null,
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
    expect(actionFor("m")?.getAttribute("href")).toBe("/education/m");
    expect(actionFor("s")?.textContent).toContain("Signed up");
    expect(actionFor("o")?.textContent).toBe("Sign up");
    expect(actionFor("o")?.getAttribute("href")).toBe("/education/o");
    expect(actionFor("c")?.textContent).toBe("View");
  });

  it("keeps Open course beside Manage for someone who runs a course they are taking", () => {
    mount([offering("e", { canManage: true, signedUp: true, myStatus: "Approved" })]);
    const links = [...container.querySelectorAll("article a[class*=dali-btn]")];
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Open course", "/education/e"],
      ["Manage", "/education/e?as=manage"],
    ]);
  });

  it.each(["card", "list"] as const)("opens the sign-up page from the title for someone who runs the course (%s)", (kind) => {
    view.current = kind;
    mount([offering("m", { canManage: true }), offering("o")]);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/education/m?as=applicant", "/education/m", "/education/o"]));
    expect(hrefs).not.toContain("/education/o?as=applicant");
  });

  it("shows a pending application as in review and links it to the offering", () => {
    mount([offering("p", { signedUp: true, myStatus: "Submitted" })]);
    expect(actionFor("p")?.textContent).toContain("In review");
    expect(actionFor("p")?.getAttribute("href")).toBe("/education/p");
  });

  it("gives an enrolled student an Open course link to the course", () => {
    mount([offering("e", { signedUp: true, myStatus: "Approved" })], "/portal/education");
    expect(actionFor("e")?.textContent).toBe("Open course");
    expect(actionFor("e")?.getAttribute("href")).toBe("/portal/education/e");
  });

  it("says when sign-ups open for a course that isn't open yet", () => {
    mount([offering("l", { signUpsOpen: false, opensAt: "2027-03-03T15:00:00Z" })]);
    expect(container.textContent).toContain("Opens Mar 3, 2027");
    expect(container.textContent).not.toContain("Closed");
  });

  it("shows a search empty state with a way to clear filters when nothing matches", () => {
    mount([offering("react", { title: "Intro to React" })]);
    const input = container.querySelector("input") as HTMLInputElement;
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "zzz");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("No courses match");
    expect(container.querySelector("[data-no-results]")).not.toBeNull();
    const clear = [...container.querySelectorAll("button")].find((b) => b.textContent === "Clear filters")!;
    act(() => clear.click());
    expect(container.textContent).toContain("Intro to React");
  });

  it("tags each card with its term, and none without one", () => {
    mount([offering("f", { termCode: "25F" }), offering("n")]);
    const card = (id: string) => [...container.querySelectorAll("article")].find((a) => a.textContent?.includes(`Course ${id}`))!;
    expect(card("f").querySelector("p")!.textContent).toContain("25F");
    expect(card("n").textContent).not.toMatch(/\d{2}[WSXF]\b/);
  });

  it("spells the term out on the portal", () => {
    mount([offering("f", { termCode: "25F" })], "/portal/education");
    expect(container.textContent).toContain("Fall 2025");
    expect(container.textContent).not.toContain("25F");
  });

  it("leads the table's detail line with the term", () => {
    view.current = "list";
    mount([offering("f", { termCode: "25F" }), offering("n")]);
    const details = [...container.querySelectorAll("tbody p")].map((p) => p.textContent);
    expect(details).toEqual(["25F, Workshop, 1 session, DALI Lab", "Workshop, 1 session, DALI Lab"]);
  });

  it("marks sign-ups open or closed on each card", () => {
    mount([offering("o"), offering("c", { signUpsOpen: false })]);
    const text = container.textContent ?? "";
    expect(text).toContain("Open for sign-up");
    expect(text).toContain("Closed");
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
    expect(container.textContent).toContain("No courses this term");
  });

  it("says when nothing is coming up in the default view", () => {
    mount([], "/education", "upcoming");
    expect(container.textContent).toContain("No upcoming courses");
  });

  it("gives a course with no cover a color card with its emoji, and keeps the picture on the rest", () => {
    view.current = "card";
    mount([offering("a", { iconEmoji: "🎨" }), offering("b", { coverSrc: "/cover.png" })]);
    const [plain, pictured] = [...container.querySelectorAll("article")];
    expect(plain!.className).toContain("os-cover-card--color");
    expect(plain!.textContent).toContain("🎨");
    expect(pictured!.className).not.toContain("os-cover-card--color");
    expect(pictured!.querySelector("img")!.getAttribute("src")).toBe("/cover.png");
  });
});

describe("whenLabel", () => {
  it("shows a date and time for one session and a range for a series", () => {
    expect(whenLabel({ startsAt: "2026-11-18T22:00:00Z", endsAt: "2026-11-18T23:00:00Z", sessionCount: 1 }, "UTC")).toBe(
      "Wed, Nov 18, 10:00 PM",
    );
    expect(whenLabel({ startsAt: "2026-09-30T20:00:00Z", endsAt: "2026-10-16T20:00:00Z", sessionCount: 6 }, "UTC")).toBe(
      "Sep 30 – Oct 16",
    );
    expect(whenLabel({ startsAt: null, endsAt: null, sessionCount: 0 }, "UTC")).toBe("Dates to be announced");
  });
});
