// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { DocsArticle } from "~/components/docs/DocsArticle";
import { HelpLayout } from "../HelpLayout";
import { buildHelpNav, HELP_OVERVIEW_SLUG, type HelpNavFile } from "~/help/nav";
import { OPEN_SEARCH_EVENT } from "~/lib/open-search";

let container: HTMLDivElement;
let root: Root;

const mount = (node: React.ReactNode) => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(MemoryRouter, null, node)));
};

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const FILE: HelpNavFile = {
  sections: [
    { key: "a", title: "Area A", description: "About A.", pages: ["start", "one", "two"] },
    { key: "b", title: "Area B", description: "About B.", pages: ["three"] },
  ],
  core: [{ key: "c", title: "Core area", description: "About C.", pages: ["four"] }],
};
const entry = (slug: string) => ({ slug, title: slug.toUpperCase(), url: `/help/articles/${slug}` });
const ALL = ["start", "one", "two", "three", "four"].map(entry);
const button = (title: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === title)!;

const DEV = [{ key: "building", title: "Building on DALI OS", open: false, groups: [{ title: "Start", pages: [{ slug: "building/overview", title: "Introduction", href: "/docs/building/overview", active: false }] }] }];
const layout = (slugs = ALL, active: string | null = "two", developer = DEV) =>
  mount(createElement(HelpLayout, { nav: buildHelpNav(FILE, slugs, active, developer), outline: [{ id: "x", text: "X" }], children: createElement("p", null, "Body") }));

describe("HelpLayout", () => {
  it("shows the top link, the current section open with the article highlighted, and a For Core group", () => {
    layout();
    const nav = container.querySelector('nav[aria-label="Help"]')!;
    expect(nav.querySelector('a[href="/help"]')?.textContent).toBe("Overview");
    expect(button("Area A").getAttribute("aria-expanded")).toBe("true");
    expect(button("Area B").getAttribute("aria-expanded")).toBe("false");
    const current = nav.querySelector('[aria-current="page"]')!;
    expect(current.textContent).toBe("TWO");
    expect(current.className).toContain("bg-os-hover-strong");
    expect(nav.textContent).toContain("For Core");
    expect(button("Core area").getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('nav[aria-label="On this page"]')).not.toBeNull();
  });

  it("shows a Search help row that opens the site-wide palette", () => {
    layout();
    const seen = vi.fn();
    window.addEventListener(OPEN_SEARCH_EVENT, seen);
    const row = button("Search help⌘K");
    expect(row).toBeDefined();
    act(() => row.click());
    window.removeEventListener(OPEN_SEARCH_EVENT, seen);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("marks Overview as the current page on the landing page", () => {
    layout(ALL, HELP_OVERVIEW_SLUG);
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe("Overview");
    expect(button("Area A").getAttribute("aria-expanded")).toBe("false");
  });

  it("adds a For developers group after For Core with its pages", () => {
    layout();
    const text = container.querySelector('nav[aria-label="Help"]')!.textContent!;
    expect(text.indexOf("For Core")).toBeLessThan(text.indexOf("For developers"));
    expect(button("Building on DALI OS")).toBeDefined();
    expect(container.querySelectorAll("hr")).toHaveLength(2);
  });

  it("opens the developer section and highlights its page on a developer page, with help areas closed", () => {
    const dev = [{ ...DEV[0]!, open: true, groups: [{ title: "Start", pages: [{ ...DEV[0]!.groups[0]!.pages[0]!, active: true }] }] }];
    layout(ALL, null, dev);
    expect(button("Building on DALI OS").getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe("Introduction");
    expect(button("Area A").getAttribute("aria-expanded")).toBe("false");
  });

  it("hides the For developers group when there are no developer sections", () => {
    layout(ALL, "two", []);
    expect(container.textContent).not.toContain("For developers");
  });

  it("hides the For Core group and heading when no Core article is visible", () => {
    layout(ALL.filter((a) => a.slug !== "four"), "two", []);
    expect(container.textContent).not.toContain("For Core");
    expect(container.querySelector("hr")).toBeNull();
  });
});

const article = (body: string, action: { label: string; to: string } | null = null) =>
  mount(createElement(DocsArticle, { title: "Rooms", description: "d", body, slugs: new Set<string>(), numberedSteps: true, action }));

describe("help article", () => {
  it("numbers ordered steps with badges and leaves unordered lists plain", () => {
    article("1. Open **Rooms**.\n2. Pick a day.\n3. Click Book.\n\n- one\n- two\n");
    const steps = container.querySelectorAll("ol > li");
    expect(Array.from(steps).map((li) => li.firstElementChild?.textContent)).toEqual(["1", "2", "3"]);
    expect(steps[0]!.textContent).toBe("1Open Rooms.");
    const bullets = container.querySelector("ul")!;
    expect(bullets.className).toContain("list-disc");
    expect(bullets.querySelectorAll("li")).toHaveLength(2);
    expect(bullets.querySelector("span")).toBeNull();
  });

  it("keeps nested lists inside a step", () => {
    article("1. Do this:\n   - a\n   - b\n2. Then that.\n");
    expect(container.querySelectorAll("ol > li")).toHaveLength(2);
    expect(container.querySelectorAll("ol > li ul li")).toHaveLength(2);
  });

  it("styles in-app links as links", () => {
    article("See [Rooms](/rooms).");
    const link = container.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/rooms");
    expect(link.className).toContain("text-os-accent-ink");
  });

  it("ends with an Open button after a divider when there is an action", () => {
    article("Text.", { label: "Open Rooms", to: "/rooms" });
    const open = Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "Open Rooms")!;
    expect(open.getAttribute("href")).toBe("/rooms");
    expect(open.parentElement!.className).toContain("border-t");
    expect(container.querySelector("article")!.lastElementChild).toBe(open.parentElement);
  });

  it("has no Open button without an action", () => {
    article("Text.");
    expect(container.textContent).not.toContain("Open");
  });
});
