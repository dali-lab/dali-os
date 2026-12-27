// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/lib/db.server");

import HelpIndex from "../help._index";
import { buildHelpNav, type HelpNavFile } from "~/help/nav";

const FILE: HelpNavFile = {
  sections: [
    { key: "a", title: "Area A", description: "About A.", pages: ["getting-started", "one"] },
    { key: "b", title: "Area B", description: "About B.", pages: ["two"] },
  ],
  core: [{ key: "c", title: "Core area", description: "About C.", pages: ["three"] }],
};
const entry = (slug: string) => ({ slug, title: slug.toUpperCase(), url: `/help/articles/${slug}` });

let container: HTMLDivElement;
let root: Root;

const mount = (slugs: string[]) => {
  const nav = buildHelpNav(FILE, slugs.map(entry), "overview");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(MemoryRouter, null, createElement(HelpIndex, { loaderData: { nav } } as never)),
    ),
  );
};

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("help landing", () => {
  it("shows the title, intro with a Getting started link, and the Start guide button", () => {
    mount(["getting-started", "one", "two", "three"]);
    expect(container.querySelector("h1")?.textContent).toBe("Help");
    const intro = container.querySelector("main p")!;
    expect(intro.textContent).toContain("How to find your way around DALI OS and get things done in it.");
    expect(intro.querySelector("a")?.getAttribute("href")).toBe("/help/articles/getting-started");
    const start = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Start guide")!;
    const tour = vi.fn();
    window.addEventListener("dali:start-tour", tour);
    act(() => start.click());
    window.removeEventListener("dali:start-tour", tour);
    expect(tour).toHaveBeenCalledTimes(1);
  });

  it("lists each area with its description and every article as a link, Core areas last", () => {
    mount(["getting-started", "one", "two", "three"]);
    const rows = Array.from(container.querySelectorAll("main section"));
    expect(rows.map((r) => r.querySelector("h2")?.textContent)).toEqual(["Area A", "Area B", "Core area"]);
    expect(rows[0]!.querySelector("p")?.textContent).toBe("About A.");
    expect(Array.from(rows[0]!.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["GETTING-STARTED", "/help/articles/getting-started"],
      ["ONE", "/help/articles/one"],
    ]);
    expect(rows[0]!.className).toContain("border-t");
  });

  it("leaves out areas and articles the viewer can't see, and the Getting started link when hidden", () => {
    mount(["one", "two"]);
    const rows = Array.from(container.querySelectorAll("main section"));
    expect(rows.map((r) => r.querySelector("h2")?.textContent)).toEqual(["Area A", "Area B"]);
    expect(container.querySelector("main p a")).toBeNull();
  });

  it("marks Overview as the current page in the nav", () => {
    mount(["one"]);
    expect(container.querySelector('nav[aria-label="Help"] [aria-current="page"]')?.textContent).toBe("Overview");
  });
});
