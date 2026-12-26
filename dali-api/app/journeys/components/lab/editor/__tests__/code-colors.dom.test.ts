// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { labEditorState } from "../extensions";
import { CODE_COLORS } from "../theme";

Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

function colors(path: string, code: string): [string, string][] {
  const state = labEditorState(path, code, { files: () => ({}), onChange: vi.fn(), onCursor: vi.fn() });
  ensureSyntaxTree(state, code.length, 5000);
  const view = new EditorView({ state, parent: document.body });
  const out: [string, string][] = [];
  const walk = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const color = n.parentElement!.closest("[class*='code-']")?.className.match(/code-([a-z0-9-]+)/)?.[1] ?? "plain";
    out.push([n.textContent!, color]);
  }
  expect(view.state.doc.toString()).toBe(code);
  view.destroy();
  return out;
}
const check = (path: string, code: string, expected: Record<string, string>) => {
  const all = colors(path, code);
  expect(Object.fromEntries(Object.keys(expected).map((text) => [text, all.find(([t]) => t === text)?.[1]]))).toEqual(expected);
};

describe("code colors", () => {
  it("gives each part of JavaScript its own color", () => {
    check("a.js", "// note\nconst total = (item) => {\n  if (item.size) return add(box, 12, null, 'hi');\n};\nclass Card {}", {
      "// note": "comment", const: "keyword", total: "function", item: "parameter", "=>": "keyword", if: "control", ".size": "plain",
      return: "control", add: "function", box: "variable", "12": "number", null: "constant", "'hi'": "string", Card: "type",
    });
  });
  it("colors CSS, HTML and JSON", () => {
    check("a.css", ".card p { color: red; margin: 12px; }", { card: "parameter", p: "type", color: "variable", red: "constant", "12px": "number" });
    check("a.html", '<p class="a">hi</p>', { p: "type", class: "parameter", '"a"': "string" });
    expect(colors("a.html", "<p>hi</p>").find(([text]) => text.includes("hi"))![1]).toBe("plain");
    check("a.json", '{"a": 1}', { '"a"': "variable", "1": "number" });
  });
  it("colors the CSS and JavaScript inside a page", () => {
    check("a.html", "<style>p { color: red; }</style><script>const x = 1;</script>", { color: "variable", red: "constant", const: "keyword" });
  });
  it("colors a parameter everywhere it is used, until something else takes its name", () => {
    expect(colors("a.js", "(m) => m.x;\nm;").filter(([t]) => t === "m").map(([, c]) => c)).toEqual(["parameter", "parameter", "variable"]);
    expect(colors("a.js", "function f(m) { { const m = 1; go(m); } }").filter(([t]) => t === "m").map(([, c]) => c)).toEqual(["parameter", "variable", "variable"]);
  });
  it("colors built-ins like Object as types, but not constants", () => {
    check("a.js", "Object.keys(MAX);\nnew Date();", { Object: "type", MAX: "variable", Date: "type" });
  });
});

describe("bracket colors", () => {
  const brackets = (path: string, code: string) =>
    colors(path, code).filter(([, c]) => c.startsWith("bracket")).flatMap(([t, c]) => [...t].map((b) => b + c.slice(-1)));
  it("match in pairs, change with depth and start over after three", () => {
    expect(brackets("a.js", "a([{ b: (1) }]);")).toEqual(["(1", "[2", "{3", "(1", ")1", "}3", "]2", ")1"]);
    expect(brackets("a.css", "@media print { a { color: red; } }")).toEqual(["{1", "{2", "}2", "}1"]);
  });
  it("skip brackets in strings, comments and page text", () => {
    expect(brackets("a.js", "a('('); // (\nb();")).toEqual(["(1", ")1", "(1", ")1"]);
    expect(brackets("a.html", "<p>(x)</p>")).toEqual([]);
  });
});

describe("contrast", () => {
  const css = readFileSync(resolve(__dirname, "../../../../../app.css"), "utf8");
  const values = (name: string) => [...css.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, "g"))].map((m) => m[1]);
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  it.each([["dark", 0], ["light", 1]] as const)("every color is defined and readable on the editor in %s mode", (_, at) => {
    const well = values("--color-os-well")[at];
    expect(CODE_COLORS.filter((c) => !(contrast(values(`--os-code-${c}`)[at] ?? well, well) >= 4.5))).toEqual([]);
  });
});
