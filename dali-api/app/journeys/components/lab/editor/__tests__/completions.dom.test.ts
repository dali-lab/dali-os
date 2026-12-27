// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { CompletionContext, type CompletionSource } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { labNames, labScope, relativePath } from "../completions";
import { labEditorState } from "../extensions";

const FILES = {
  "index.html": '<main class="card big" id="app"></main>',
  "pages/about.html": "",
  "css/site.css": ".hero, #top:hover { color: #fff; margin: .5em }",
};

/** Suggestions with the cursor at the | in the code. */
async function suggest(path: string, marked: string): Promise<string[]> {
  const pos = marked.indexOf("|");
  const code = marked.slice(0, pos) + marked.slice(pos + 1);
  const state = labEditorState(path, code, { files: () => ({ ...FILES, [path]: code }), onChange: vi.fn(), onCursor: vi.fn() });
  ensureSyntaxTree(state, code.length, 5000);
  const context = new CompletionContext(state, pos, false);
  const results = await Promise.all(state.languageDataAt<CompletionSource>("autocomplete", pos).filter((s) => typeof s === "function").map((s) => s(context)));
  return results.flatMap((r) => {
    if (!r) return [];
    const typed = code.slice(r.from, pos).toLowerCase();
    return r.options.map((o) => o.label).filter((l) => l.toLowerCase().startsWith(typed));
  });
}

describe("suggestions", () => {
  it("cover browser objects, common members and the file's own names", async () => {
    expect(await suggest("a.js", "document.querySel|")).toEqual(["querySelector", "querySelectorAll"]);
    expect(await suggest("a.js", "const members = [];\nmem|")).toContain("members");
    expect((await suggest("a.js", "const members = [];\nmembers.fil|"))[0]).toBe("filter");
    expect(await suggest("a.js", "go().th|")).toContain("then");
    expect(await suggest("a.js", "Math.ro|")).toEqual(["round"]);
  });
  it("cover HTML tags and CSS properties and values", async () => {
    expect(await suggest("index.html", "<sec|")).toContain("section");
    expect(await suggest("a.css", "a { back| }")).toContain("background-color");
    expect(await suggest("a.css", "a { display: fl| }")).toContain("flex");
  });
  it("offer the lab's classes and ids where they fit", async () => {
    expect(await suggest("a.css", ".c|")).toContain("card");
    expect(await suggest("a.css", "#a|")).toContain("app");
    expect(await suggest("index.html", '<p class="card he|"></p>')).toContain("hero");
    expect(await suggest("a.js", 'document.querySelector("#to|")')).toEqual(["#top"]);
    expect(await suggest("a.js", 'document.getElementById("a|")')).toEqual(["app"]);
    expect(await suggest("a.js", 'box.classList.add("b|")')).toEqual(["big"]);
  });
  it("offer the lab's files as links from the page's folder", async () => {
    expect(await suggest("pages/about.html", '<link href="|">')).toEqual(["../index.html", "../css/site.css"]);
  });
  it("stay quiet in strings, comments, numbers and values", async () => {
    expect(await suggest("a.js", '"hello.fi|"')).toEqual([]);
    expect(await suggest("a.js", "// x.fi|")).toEqual([]);
    expect(await suggest("a.js", "1.|")).toEqual([]);
    expect(await suggest("a.css", "a { margin: .c| }")).not.toContain("card");
  });
});

it("never suggests from DALI's own page", () => {
  document.body.innerHTML = "<p>private</p>";
  (window as unknown as Record<string, unknown>).__app = "secret";
  const scope = labScope();
  expect(scope.document).not.toBe(document);
  expect((scope.document as Document).body.textContent).toBe("");
  expect("__app" in scope || "window" in scope || "localStorage" in scope).toBe(false);
});

it("collects class and id names but not colors or decimals", () => {
  expect(labNames(FILES)).toEqual({ classes: ["big", "card", "hero"], ids: ["app", "top"] });
});

it("writes links relative to the page", () => {
  expect([relativePath("a/b.html", "a/c.css"), relativePath("a/b.html", "c.css"), relativePath("b.html", "a/c.css")]).toEqual(["c.css", "../c.css", "a/c.css"]);
});
