// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, Text } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { guidesAt } from "../indent-guides";
import { labEditorState } from "../extensions";

Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

const MOD = /Mac/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true };

function open(path: string, marked: string) {
  const pos = marked.indexOf("|");
  const code = marked.slice(0, pos) + marked.slice(pos + 1);
  const onChange = vi.fn();
  const state = labEditorState(path, code, { files: () => ({}), onChange, onCursor: vi.fn() });
  ensureSyntaxTree(state, code.length, 5000);
  const view = new EditorView({ state, parent: document.body });
  view.dispatch({ selection: EditorSelection.cursor(pos) });
  return {
    view,
    onChange,
    type(text: string) {
      const { from, to } = view.state.selection.main;
      const insert = () => view.state.update(view.state.replaceSelection(text), { userEvent: "input.type" });
      if (!view.state.facet(EditorView.inputHandler).some((h) => h(view, from, to, text, insert))) view.dispatch(insert());
    },
    key: (key: string, extra: KeyboardEventInit = {}, keyCode = key.toUpperCase().charCodeAt(0)) =>
      runScopeHandlers(view, new KeyboardEvent("keydown", { key, keyCode, ...extra } as KeyboardEventInit), "editor"),
    text() {
      const { head } = view.state.selection.main;
      const doc = view.state.doc.toString();
      return `${doc.slice(0, head)}|${doc.slice(head)}`;
    },
  };
}

describe("typing", () => {
  it("closes brackets, quotes and tags", () => {
    const js = open("a.js", "go|");
    js.type("(");
    expect(js.text()).toBe("go(|)");
    js.type('"');
    expect(js.text()).toBe('go("|")');
    const html = open("a.html", "<div|");
    html.type(">");
    expect(html.text()).toBe("<div>|</div>");
  });
  it("opens an indented line between braces", () => {
    const js = open("a.js", "if (x) {|}");
    js.key("Enter", {}, 13);
    expect(js.text()).toBe("if (x) {\n  |\n}");
  });
  it("indents and outdents with Tab", () => {
    const js = open("a.js", "|x");
    js.key("Tab", {}, 9);
    expect(js.view.state.doc.toString()).toBe("  x");
    js.key("Tab", { shiftKey: true }, 9);
    expect(js.view.state.doc.toString()).toBe("x");
  });
  it.each([["a.js", "x", "// x"], ["a.css", "a{}", "/* a{} */"], ["a.html", "<p>", "<!-- <p> -->"]])("comments a line in %s", (path, code, commented) => {
    const e = open(path, `|${code}`);
    e.key("/", MOD, 191);
    expect(e.view.state.doc.toString()).toBe(commented);
  });
  it("moves a line and selects the next match", () => {
    const e = open("a.js", "|a;\nb;");
    e.key("ArrowDown", { altKey: true }, 40);
    expect(e.view.state.doc.toString()).toBe("b;\na;");
    const m = open("a.js", "|ab ab");
    m.key("d", MOD);
    m.key("d", MOD);
    expect(m.view.state.selection.ranges).toHaveLength(2);
  });
  it("undoes edits, including ones made by keys", () => {
    const e = open("a.js", "|x");
    e.key("Tab", {}, 9);
    e.key("z", MOD);
    expect(e.view.state.doc.toString()).toBe("x");
    expect(e.onChange).toHaveBeenLastCalledWith("x");
  });
});

it("draws guides for each indent and carries them through blank lines", () => {
  const doc = Text.of(["a {", "  b {", "", "    c", "  }", "}", ""]);
  expect([1, 2, 3, 4, 5, 6, 7].map((n) => guidesAt(doc, n))).toEqual([0, 1, 1, 2, 1, 0, 0]);
});
