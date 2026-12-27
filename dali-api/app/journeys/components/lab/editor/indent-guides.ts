import { RangeSetBuilder, type Text } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";

const TAB_SIZE = 2;
const LOOK_AROUND = 50;

function columns(line: string): number | null {
  if (!line.trim()) return null;
  return [.../^[ \t]*/.exec(line)![0]].reduce((n, c) => n + (c === "\t" ? TAB_SIZE : 1), 0);
}

/** How many guides a line shows. A blank line continues the shallower of the lines around it. */
export function guidesAt(doc: Text, line: number): number {
  const own = columns(doc.line(line).text);
  if (own !== null) return Math.ceil(own / TAB_SIZE);
  const near = (step: 1 | -1) => {
    for (let i = 1; i <= LOOK_AROUND; i++) {
      const at = line + step * i;
      if (at < 1 || at > doc.lines) return 0;
      const found = columns(doc.line(at).text);
      if (found !== null) return found;
    }
    return 0;
  };
  return Math.ceil(Math.min(near(-1), near(1)) / TAB_SIZE);
}

function build(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      const guides = guidesAt(view.state.doc, line.number);
      if (guides > 0) {
        builder.add(line.from, line.from, Decoration.line({ class: "cm-indent-guides", attributes: { style: `--guides: ${guides}` } }));
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export const indentGuides = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);
