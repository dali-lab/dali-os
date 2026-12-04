// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), copyText: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => Object.assign(vi.fn(), { success: m.success, error: m.error, info: vi.fn() }) }));
vi.mock("~/lib/clipboard", () => ({ copyText: m.copyText }));

import { DocsArticle } from "../DocsArticle";
import { DocsLayout } from "../DocsLayout";
import { languageLabel } from "../CodeBlock";
import { buildNavModel, parseDocPage, type DocNavFile } from "~/docs/model";

let container: HTMLDivElement;
let root: Root;

const mount = (node: React.ReactNode) => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(MemoryRouter, null, node)));
};

const article = (body: string) =>
  mount(createElement(DocsArticle, { title: "Webhooks", description: "Receive signed events.", body, slugs: new Set(["building/api-keys"]) }));

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("DocsArticle", () => {
  it("shows the title and summary, and gives h2 and h3 headings ids with anchor links", () => {
    article("## What gets delivered\n\n### A `code` step\n");
    expect(container.querySelector("h1")?.textContent).toBe("Webhooks");
    expect(container.textContent).toContain("Receive signed events.");
    const h2 = container.querySelector("h2")!;
    expect(h2.id).toBe("what-gets-delivered");
    expect(h2.querySelector("a")?.getAttribute("href")).toBe("#what-gets-delivered");
    expect(container.querySelector("h3")?.id).toBe("a-code-step");
  });

  it("renders a Note blockquote as a callout without the Note label", () => {
    article("> **Note:** Read the raw body first.\n\n> A plain quote.");
    const callout = container.querySelector('[role="note"]')!;
    expect(callout.textContent?.trim()).toBe("Read the raw body first.");
    expect(container.querySelectorAll("blockquote")).toHaveLength(1);
    expect(container.querySelector("blockquote")?.textContent?.trim()).toBe("A plain quote.");
  });

  it("renders a fenced block with a language label and copies its code", async () => {
    m.copyText.mockResolvedValue(true);
    article('```json\n{ "a": 1 }\n```\n');
    expect(container.querySelector("figcaption")?.textContent).toContain("JSON");
    expect(container.querySelector("pre")?.textContent).toBe('{ "a": 1 }');
    const copy = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Copy")!;
    await act(async () => copy.click());
    expect(m.copyText).toHaveBeenCalledWith('{ "a": 1 }');
    expect(m.success).toHaveBeenCalledWith("Copied");
  });

  it("tells the reader when copying fails", async () => {
    m.copyText.mockResolvedValue(false);
    article("```\nplain\n```\n");
    expect(container.querySelector("figcaption")?.textContent).toContain("Text");
    await act(async () => (Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Copy") as HTMLButtonElement).click());
    expect(m.error).toHaveBeenCalled();
    expect(m.success).not.toHaveBeenCalled();
  });

  it("keeps inline code out of the code block chrome", () => {
    article("Use `whsec_` here.");
    expect(container.querySelector("figure")).toBeNull();
    expect(container.querySelector("code")?.textContent).toBe("whsec_");
  });

  it("renders tables with header cells", () => {
    article("| Header | Value |\n| --- | --- |\n| DALI-Event | The type |\n");
    expect(Array.from(container.querySelectorAll("th")).map((t) => t.textContent)).toEqual(["Header", "Value"]);
    expect(container.querySelector("td")?.textContent).toBe("DALI-Event");
  });

  it("lets table columns size to their content instead of breaking letters apart", () => {
    article("| Name | Type |\n| --- | --- |\n| `applicationForm` | object |\n");
    expect(container.querySelector("table")?.className).toContain("[word-break:normal]");
    expect(container.querySelector("th")?.className).toContain("whitespace-nowrap");
    expect(container.querySelector("td")?.className).toContain("[&_code]:whitespace-nowrap");
  });

  it("sends docs links under /docs and opens other links in a new tab", () => {
    article("[Keys](/building/api-keys#scopes), [Task](/projects/1) and [Site](https://example.com).");
    const links = Array.from(container.querySelectorAll("a")).filter((a) => !a.closest("h1,h2,h3"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/docs/building/api-keys#scopes", "/projects/1", "https://example.com"]);
    expect(links[2]!.getAttribute("target")).toBe("_blank");
    expect(links[0]!.getAttribute("target")).toBeNull();
  });
});

describe("languageLabel", () => {
  it("names common languages and falls back to the raw tag or Text", () => {
    expect(languageLabel("js")).toBe("JavaScript");
    expect(languageLabel("python")).toBe("Python");
    expect(languageLabel("zig")).toBe("zig");
    expect(languageLabel(null)).toBe("Text");
  });
});

describe("DocsLayout", () => {
  const nav: DocNavFile = {
    sections: [
      { key: "a", title: "Section A", groups: [{ title: "First group", pages: ["a/one", "a/two"] }] },
      { key: "b", title: "Section B", groups: [{ title: "Other group", pages: ["b/three"] }] },
    ],
  };
  const pages = new Map(
    [["a/one", "One"], ["a/two", "Two"], ["b/three", "Three"]].map(([slug, title]) => [slug, parseDocPage(slug!, `---\ntitle: ${title}\n---\nx`)]),
  );
  const mountLayout = () =>
    mount(
      createElement(
        DocsLayout,
        {
          nav: buildNavModel(nav, pages, "a/two"),
          outline: [{ id: "first", text: "First" }, { id: "second", text: "Second" }],
          children: createElement("p", null, "Article"),
        },
      ),
    );
  const sectionButton = (title: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === title)!;

  it("opens the current section with groups and the current page highlighted, and collapses the other", () => {
    mountLayout();
    expect(sectionButton("Section A").getAttribute("aria-expanded")).toBe("true");
    expect(sectionButton("Section B").getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).toContain("First group");
    expect(container.textContent).not.toContain("Other group");
    const current = container.querySelector('[aria-current="page"]')!;
    expect(current.textContent).toBe("Two");
    expect(current.getAttribute("href")).toBe("/docs/a/two");
  });

  it("toggles a section", () => {
    mountLayout();
    act(() => sectionButton("Section B").click());
    expect(container.textContent).toContain("Other group");
    act(() => sectionButton("Section A").click());
    expect(container.textContent).not.toContain("First group");
  });

  it("lists the article's h2s under On this page and marks the first as current", () => {
    mountLayout();
    const outline = container.querySelector('nav[aria-label="On this page"]')!;
    expect(Array.from(outline.querySelectorAll("a")).map((a) => a.getAttribute("href"))).toEqual(["#first", "#second"]);
    expect(outline.querySelector('[aria-current="location"]')?.textContent).toBe("First");
    expect(container.textContent).toContain("Article");
  });

  it("omits the outline when the page has no h2s", () => {
    mount(createElement(DocsLayout, { nav: [], outline: [], children: "x" }));
    expect(container.querySelector('nav[aria-label="On this page"]')).toBeNull();
  });
});
