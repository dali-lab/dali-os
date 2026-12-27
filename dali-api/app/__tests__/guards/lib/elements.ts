import ts from "typescript";
import { appSourceFiles, parseAppFile } from "./source";

export type El = {
  file: string;
  line: number;
  name: string;
  node: ts.JsxOpeningElement | ts.JsxSelfClosingElement;
  parent: El | undefined;
  children: El[];
  /** The attribute as written, quotes and braces included. */
  attr: (name: string) => string | undefined;
  /** Every string the attribute can hold: both sides of a ternary, cn() arguments, template text, constants and helpers of the same file. */
  strings: (name: string) => string[];
  /** All of `className`'s strings in one line, whatever the way they are put together. */
  cls: string;
  /** Every string the children can show, through ternaries, templates and constants. Nested elements are left out. */
  text: string[];
};

type Scope = Map<string, ts.Node[]>;
const COMPARES = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.LessThanToken, ts.SyntaxKind.GreaterThanEqualsToken, ts.SyntaxKind.LessThanEqualsToken,
]);
const JOINS = /^(cn|clsx|twMerge)$/;

function scopeOf(sf: ts.SourceFile): Scope {
  const scope: Scope = new Map();
  const add = (name: string, node: ts.Node) => scope.set(name, [...(scope.get(name) ?? []), node]);
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) add(node.name.text, node.initializer);
    else if (ts.isFunctionDeclaration(node) && node.name && node.body) add(node.name.text, node);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return scope;
}

function returned(fn: ts.FunctionLikeDeclaration): ts.Node[] {
  if (!fn.body) return [];
  if (!ts.isBlock(fn.body)) return [fn.body];
  const out: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isReturnStatement(node) && node.expression) out.push(node.expression);
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
  };
  ts.forEachChild(fn.body, visit);
  return out;
}

/** Every string literal an expression can come out as. Conditions, JSX and calls to other files are not followed. */
function stringsOf(node: ts.Node | undefined, scope: Scope, seen: ReadonlySet<ts.Node> = new Set()): string[] {
  if (!node || seen.has(node) || seen.size > 40) return [];
  const next = new Set(seen).add(node);
  const go = (n: ts.Node | undefined) => stringsOf(n, scope, next);
  const all = (ns: readonly (ts.Node | undefined)[]) => ns.flatMap(go);

  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isTemplateExpression(node))
    return [[node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join("\u0001"), ...all(node.templateSpans.map((s) => s.expression))];
  if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node))
    return go(node.expression);
  if (ts.isConditionalExpression(node)) return all([node.whenTrue, node.whenFalse]);
  if (ts.isBinaryExpression(node)) {
    if (COMPARES.has(node.operatorToken.kind)) return [];
    return node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? go(node.right) : all([node.left, node.right]);
  }
  if (ts.isArrayLiteralExpression(node)) return all(node.elements);
  if (ts.isObjectLiteralExpression(node))
    return node.properties.flatMap((p) => (ts.isPropertyAssignment(p) ? [...(ts.isStringLiteral(p.name) ? [p.name.text] : []), ...go(p.initializer)] : []));
  if (ts.isIdentifier(node)) {
    const values = (scope.get(node.text) ?? []).filter((v) => !ts.isFunctionLike(v) && !seen.has(v));
    return values.length > 3 ? [] : all(values);
  }
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    if (!ts.isIdentifier(node.expression)) return [];
    const key = ts.isPropertyAccessExpression(node) ? node.name.text : undefined;
    return (scope.get(node.expression.text) ?? []).flatMap((value) => {
      let object = value;
      while (ts.isAsExpression(object) || ts.isSatisfiesExpression(object)) object = object.expression;
      if (!ts.isObjectLiteralExpression(object)) return [];
      return object.properties.flatMap((p) => (ts.isPropertyAssignment(p) && (!key || p.name.getText() === key) ? go(p.initializer) : []));
    });
  }
  if (ts.isCallExpression(node)) {
    const callee = node.expression.getText();
    if (JOINS.test(callee)) return all(node.arguments);
    if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "join") return go(node.expression.expression);
    return (scope.get(callee) ?? []).filter((f): f is ts.FunctionLikeDeclaration & ts.Node => ts.isFunctionLike(f)).flatMap((f) => all(returned(f)));
  }
  return [];
}

export function elementsOf(sf: ts.SourceFile): El[] {
  const out: El[] = [];
  let scope: Scope | undefined;
  const strings = (node: ts.Node | undefined) => stringsOf(node, (scope ??= scopeOf(sf)));
  const visit = (node: ts.Node, parent: El | undefined) => {
    const open = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : undefined;
    let here = parent;
    if (open) {
      const attrs = new Map<string, ts.JsxAttribute>();
      for (const p of open.attributes.properties) if (ts.isJsxAttribute(p)) attrs.set(p.name.getText(), p);
      const body = ts.isJsxElement(node) ? node.children : [];
      const el: El = {
        file: sf.fileName,
        line: sf.getLineAndCharacterOfPosition(open.getStart()).line + 1,
        name: open.tagName.getText(),
        node: open,
        parent,
        children: [],
        attr: (name) => (attrs.has(name) ? (attrs.get(name)!.initializer?.getText() ?? "") : undefined),
        strings: (name) => strings(attrs.get(name)?.initializer),
        get cls() {
          const value = this.strings("className").join(" ");
          Object.defineProperty(this, "cls", { value });
          return value;
        },
        get text() {
          const value = body.flatMap((c) => (ts.isJsxText(c) ? [c.text.replace(/\s+/g, " ").trim()] : strings(c))).filter(Boolean);
          Object.defineProperty(this, "text", { value });
          return value;
        },
      };
      out.push(el);
      parent?.children.push(el);
      here = el;
    }
    ts.forEachChild(node, (child) => visit(child, here));
  };
  visit(sf, undefined);
  return out;
}

let cached: Map<string, El[]> | undefined;

/** Every JSX element of the app, by file. The first call parses the tree, so make it while the test file loads, not inside a test. */
export function appElements(): Map<string, El[]> {
  return (cached ??= new Map(appSourceFiles().filter((f) => f.endsWith(".tsx")).map((f) => [f, elementsOf(parseAppFile(f))])));
}

/** The elements of a snippet, to show that a rule bites and what it lets through. */
export function sample(source: string, file = "sample.tsx"): El[] {
  return elementsOf(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
}

export const within = (el: El): El[] => el.children.flatMap((c) => [c, ...within(c)]);
export const inside = (el: El, name: RegExp): boolean => (el.parent ? name.test(el.parent.name) || inside(el.parent, name) : false);
/** Every string the element shows, its nested elements included. */
export const words = (el: El): string[] => [...el.text, ...within(el).flatMap((e) => e.text)];
