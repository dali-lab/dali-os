import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder, type EditorState } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";
import { codeClass } from "./theme";

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>["resolve"]>;

const MAX_CHARS = 100_000;
const OPEN = new Set(["(", "[", "{", "InterpolationStart"]);
const CLOSE = new Set([")", "]", "}", "InterpolationEnd"]);
const BRACKETS = [codeClass("bracket-1"), codeClass("bracket-2"), codeClass("bracket-3")].map((c) => Decoration.mark({ class: c }));
const PARAMETER = Decoration.mark({ class: codeClass("parameter") });
const FUNCTION = Decoration.mark({ class: codeClass("function") });
const TYPE = Decoration.mark({ class: codeClass("type") });
const TYPE_NAME = /^[A-Z]\w*[a-z]\w*$/;

function defines(node: SyntaxNode, name: string, state: EditorState): boolean {
  let found = false;
  node.cursor().iterate((n) => {
    if (n.name === "VariableDefinition" && state.sliceDoc(n.from, n.to) === name) found = true;
    return !found;
  });
  return found;
}

/** Whether the name refers to a parameter: the nearest scope that defines it is a function's parameter list. */
function isParameter(node: SyntaxNode, name: string, state: EditorState): boolean {
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (scope.name === "ParamList") return node.name === "VariableDefinition";
    if (scope.name === "Block" && scope.getChildren("VariableDeclaration").some((d) => declares(d, name, state))) return false;
    const params = scope.getChild("ParamList");
    if (params && defines(params, name, state)) return true;
  }
  return false;
}

function declares(declaration: SyntaxNode, name: string, state: EditorState): boolean {
  return declaration.getChildren("VariableDefinition").some((d) => state.sliceDoc(d.from, d.to) === name);
}

function holdsFunction(node: SyntaxNode): boolean {
  const value = node.nextSibling?.nextSibling;
  return node.nextSibling?.name === "Equals" && (value?.name === "ArrowFunction" || value?.name === "FunctionExpression");
}

function nameColor(node: SyntaxNode, state: EditorState): Decoration | null {
  const name = state.sliceDoc(node.from, node.to);
  if (TYPE_NAME.test(name)) return TYPE;
  if (isParameter(node, name, state)) return PARAMETER;
  return node.name === "VariableDefinition" && holdsFunction(node) ? FUNCTION : null;
}

/** Colors that need the code's structure: bracket depth, parameters wherever they're used, and built-in types. */
export function structureColors(state: EditorState, to = state.doc.length): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  if (state.doc.length > MAX_CHARS) return builder.finish();
  let depth = 0;
  syntaxTree(state).iterate({
    to,
    enter: (n) => {
      if (OPEN.has(n.name)) {
        builder.add(n.from, n.to, BRACKETS[depth % BRACKETS.length]);
        depth += 1;
      } else if (CLOSE.has(n.name)) {
        depth = Math.max(0, depth - 1);
        builder.add(n.from, n.to, BRACKETS[depth % BRACKETS.length]);
      } else if (n.name === "VariableName" || n.name === "VariableDefinition") {
        const mark = nameColor(n.node, state);
        if (mark) builder.add(n.from, n.to, mark);
      }
    },
  });
  return builder.finish();
}

export const codeColors = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = structureColors(view.state, view.viewport.to);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
        this.decorations = structureColors(u.state, u.view.viewport.to);
      }
    }
  },
  { decorations: (v) => v.decorations },
);
