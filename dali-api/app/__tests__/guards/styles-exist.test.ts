import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { compile } from "tailwindcss";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { API_ROOT, APP_ROOT, appSourceFiles, parseAppFile, readAppFile } from "./lib/source";
import { APP_CSS } from "./lib/contrast";

const require = createRequire(join(API_ROOT, "package.json"));
/** The games and landing scenes style themselves. */
const files = appSourceFiles().filter((f) => !/^components\/(alumni-game|home\/landing)\//.test(f));

/** Names with no rule of their own: hooks for code and tests, BlockNote's, and one styled in its own component. */
const HOOKS = [
  "cm-indent-guides",
  "bn-menu-item",
  "bn-shadcn",
  "bn-thread-comment",
  "bn-thread-expand-prompt",
  "bn-thread-orphaned",
  "dali-cmp-bar__label",
  "dali-comment-actions",
  "dali-doc-rail__header",
  "dali-find-bar__row--replace",
  "dali-task",
  "launch-tour-pulse",
  "os-save-bar",
  "signing-field--readonly",
  "signing-variable",
];

/** Every literal class name written where a class goes: a className attribute, or a className / *Class* value. */
function classNames(file: string): string[] {
  const out: string[] = [];
  const holds = (name: string) => /class(name)?s?$/i.test(name) || /_CLASS(ES)?$/.test(name);
  const collect = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node)) out.push(...node.text.split(/\s+/));
    else if (ts.isTemplateExpression(node)) {
      const pieces = [node.head, ...node.templateSpans.map((s) => s.literal)];
      pieces.forEach((p, i) => {
        let text = p.text;
        if (i > 0) text = text.replace(/^\S+/, "");
        if (i < pieces.length - 1) text = text.replace(/\S+$/, "");
        out.push(...text.split(/\s+/));
      });
      node.templateSpans.forEach((s, i) => /(^|\s)$/.test(pieces[i].text) && collect(s.expression));
    } else if (ts.isConditionalExpression(node)) {
      collect(node.whenTrue);
      collect(node.whenFalse);
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken && node.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) {
        if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) collect(node.left);
        collect(node.right);
      }
    } else if (ts.isCallExpression(node)) {
      if (/^(cn|clsx|twMerge)$/.test(node.expression.getText())) node.arguments.forEach((a) => collect(a));
    } else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isJsxExpression(node)) {
      if (node.expression) collect(node.expression);
    } else if (ts.isObjectLiteralExpression(node)) {
      node.properties.forEach((p) => ts.isPropertyAssignment(p) && collect(p.initializer));
    }
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && holds(node.name.getText()) && node.initializer) collect(node.initializer);
    else if (ts.isPropertyAssignment(node) && holds(node.name.getText())) collect(node.initializer);
    else if (ts.isVariableDeclaration(node) && holds(node.name.getText()) && node.initializer) collect(node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(parseAppFile(file));
  return out.filter(Boolean);
}

const ownStyles = () =>
  readdirSync(APP_ROOT, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".css") && f !== "app.css")
    .map((f) => readFileSync(join(APP_ROOT, f), "utf8"))
    .join("\n");

async function builtBy(candidates: string[]) {
  const load = (id: string, base: string) => {
    const path = id === "tailwindcss" ? require.resolve("tailwindcss/index.css") : join(base, id);
    return { path, base: dirname(path), content: readFileSync(path, "utf8") };
  };
  const { build } = await compile(APP_CSS, {
    base: API_ROOT,
    loadStylesheet: async (id, base) => load(id, base),
    loadModule: async (id, base) => ({ path: id, base, module: require(id) }),
  });
  return build(candidates);
}

const used = new Map<string, string>();
for (const f of files.filter((f) => /class/i.test(readAppFile(f)))) for (const c of classNames(f)) if (!used.has(c)) used.set(c, f);

describe("app.css", () => {
  it("holds every class the app writes", async () => {
    const css = (await builtBy([...used.keys()])) + ownStyles();
    const defined = new Set([...css.matchAll(/\.((?:\\[0-9a-f]+ ?|\\.|[\w-])+)/gi)].map(([, c]) => c.replace(/\\3(\d) ?/g, "$1").replace(/\\(.)/g, "$1")));
    const missing = [...used].filter(([c]) => !defined.has(c) && !HOOKS.includes(c) && !/^(group|peer)(\/|$)/.test(c)).map(([c, f]) => `${c} (${f})`);
    expect(missing).toEqual([]);
  }, 60_000);

  it("holds every animation the app names", () => {
    const missing = files.flatMap((f) =>
      [...readAppFile(f).matchAll(/animate-\[([a-z][\w-]*?)_/g)]
        .filter(([, name]) => !["spin", "ping", "pulse", "bounce"].includes(name) && !APP_CSS.includes(`@keyframes ${name} {`))
        .map(([, name]) => `${name} (${f})`),
    );
    expect(missing).toEqual([]);
  });
});
