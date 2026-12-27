// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { EditorPane } from "../EditorPane";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 15_000 });

Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

let container: HTMLDivElement;
let root: Root;
const onChange = vi.fn();
const render = (files: Record<string, string>, activePath: string) =>
  act(async () =>
    root.render(<EditorPane files={files} tabs={Object.keys(files)} activePath={activePath} onSelect={vi.fn()} onClose={vi.fn()} onChange={onChange} />),
  );
const until = (check: () => void) =>
  vi.waitFor(
    async () => {
      await act(async () => new Promise((r) => setTimeout(r, 20)));
      check();
    },
    { timeout: 10_000 },
  );
const problems = () => container.querySelector("[aria-label='Problems']");
const status = () => container.querySelector("[aria-label='Editor status']")!.textContent;
const editor = () => EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!;
const ready = () => until(() => expect(container.querySelector(".cm-editor")).not.toBeNull());

beforeEach(() => {
  vi.stubGlobal("CSS", { supports: (p: string) => p === "color" });
  onChange.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("lists problems, underlines them in the code, and jumps to one when clicked", async () => {
  await render({ "a.css": "a {\n  colr: red;\n}", "b.js": "let = ;" }, "a.css");
  await until(() => expect(problems()).not.toBeNull());
  expect(problems()!.textContent).toBe("colr isn't a CSS property.Line 2");
  expect(container.querySelector(".cm-lintRange-warning")!.textContent).toBe("colr");
  expect(status()).toContain("0 errors1 warning");
  expect(container.querySelectorAll("[aria-label='has errors']")).toHaveLength(1);

  await act(async () => container.querySelector<HTMLButtonElement>("[aria-label='Problems'] button")!.click());
  const { from, to } = editor().state.selection.main;
  expect(editor().state.sliceDoc(from, to)).toBe("colr");
  expect(status()).toContain("Line 2, column 7 (4 selected)");
});

it("clears a problem once the code is fixed", async () => {
  await render({ "a.css": "a { colr: red; }" }, "a.css");
  await until(() => expect(problems()).not.toBeNull());
  await render({ "a.css": "a { color: red; }" }, "a.css");
  expect(editor().state.doc.toString()).toBe("a { color: red; }");
  await until(() => expect(problems()).toBeNull());
  expect(container.querySelector(".cm-lintRange")).toBeNull();
});

it("reports edits for the open file", async () => {
  await render({ "a.js": "x", "b.js": "y" }, "a.js");
  await ready();
  act(() => editor().dispatch({ changes: { from: 1, insert: "1" } }));
  expect(onChange).toHaveBeenLastCalledWith("a.js", "x1");
  await render({ "a.js": "x1", "b.js": "y" }, "b.js");
  act(() => editor().dispatch({ changes: { from: 1, insert: "2" } }));
  expect(onChange).toHaveBeenLastCalledWith("b.js", "y2");
});

it("keeps each file's cursor and undo history when switching tabs", async () => {
  await render({ "a.js": "x", "b.js": "y" }, "a.js");
  await ready();
  act(() => editor().dispatch({ changes: { from: 1, insert: "1" }, selection: { anchor: 2 } }));
  await render({ "a.js": "x1", "b.js": "y" }, "b.js");
  expect(editor().state.doc.toString()).toBe("y");
  expect(status()).toContain("Line 1, column 1");
  await render({ "a.js": "x1", "b.js": "y" }, "a.js");
  expect(status()).toContain("Line 1, column 3");
  act(() => void undo(editor()));
  expect(onChange).toHaveBeenLastCalledWith("a.js", "x");
});

it("shows the new code when a closed file changed while it was away", async () => {
  await render({ "a.js": "old", "b.js": "y" }, "a.js");
  await ready();
  await render({ "a.js": "new", "b.js": "y" }, "b.js");
  await render({ "a.js": "new", "b.js": "y" }, "a.js");
  expect(editor().state.doc.toString()).toBe("new");
});

it("names the editor and the file type", async () => {
  await render({ "notes.txt": "hi" }, "notes.txt");
  await ready();
  expect(container.querySelector("[aria-label='Editing notes.txt']")).not.toBeNull();
  expect(status()).toContain("Plain text");
});
