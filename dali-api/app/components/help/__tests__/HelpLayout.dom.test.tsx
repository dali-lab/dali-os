// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { DocsArticle } from "~/components/docs/DocsArticle";
import { HelpLayout } from "../HelpLayout";
import { buildHelpNav, type HelpNavFile } from "~/help/nav";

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
  top: ["start"],
  sections: [
    { key: "a", title: "Area A", pages: ["one", "two"] },
    { key: "b", title: "Area B", pages: ["three"] },
  ],
  core: [{ key: "c", title: "Core area", pages: ["four"] }],
};
const entry = (slug: string) => ({ slug, title: slug.toUpperCase(), url: `/help/articles/${slug}` });
const ALL = ["start", "one", "two", "three", "four"].map(entry);
const button = (title: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === title)!;

const layout = (slugs = ALL, active = "two") =>
  mount(createElement(HelpLayout, { nav: buildHelpNav(FILE, slugs, active), outline: [{ id: "x", text: "X" }], children: createElement("p", null, "Body") }));

describe("HelpLayout", () => {
  it("shows the top link, the current section open with the article highlighted, and a For Core group", () => {
    layout();
    const nav = container.querySelector('nav[aria-label="Help"]')!;
    expect(nav.querySelector('a[href="/help/articles/start"]')?.textContent).toBe("START");
    expect(button("Area A").getAttribute("aria-expanded")).toBe("true");
    expect(button("Area B").getAttribute("aria-expanded")).toBe("false");
    const current = nav.querySelector('[aria-current="page"]')!;
    expect(current.textContent).toBe("TWO");
    expect(current.className).toContain("bg-os-hover-strong");
    expect(nav.textContent).toContain("For Core");
    expect(button("Core area").getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('nav[aria-label="On this page"]')).not.toBeNull();
  });

  it("hides the For Core group and heading when no Core article is visible", () => {
    layout(ALL.filter((a) => a.slug !== "four"));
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
    expect(link.className).toContain("text-os-accent");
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
