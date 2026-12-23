import type { Completion, CompletionContext, CompletionResult, CompletionSource } from "@codemirror/autocomplete";
import { cssLanguage } from "@codemirror/lang-css";
import { htmlLanguage } from "@codemirror/lang-html";
import { javascriptLanguage, scopeCompletionSource } from "@codemirror/lang-javascript";
import { syntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import type { LabFiles } from "~/journeys/lib/types";

export interface LabNames {
  classes: string[];
  ids: string[];
}

const unique = (names: string[]) => [...new Set(names)].sort();

/** Every class and id the lab's HTML and CSS files mention. */
export function labNames(files: LabFiles): LabNames {
  const classes: string[] = [];
  const ids: string[] = [];
  for (const [path, code] of Object.entries(files)) {
    if (/\.html?$/i.test(path)) {
      for (const m of code.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) classes.push(...(m[1] ?? m[2]).split(/\s+/).filter(Boolean));
      for (const m of code.matchAll(/\bid\s*=\s*(?:"([^"\s]+)"|'([^'\s]+)')/gi)) ids.push(m[1] ?? m[2]);
    } else if (/\.css$/i.test(path)) {
      for (const m of code.matchAll(/([^{};]*)\{/g)) {
        for (const s of m[1].matchAll(/([.#])(-?[a-z_][\w-]*)/gi)) (s[1] === "." ? classes : ids).push(s[2]);
      }
    }
  }
  return { classes: unique(classes), ids: unique(ids) };
}

/** `to` written as a link from the page or file at `from`. */
export function relativePath(from: string, to: string): string {
  const base = from.split("/").slice(0, -1);
  const target = to.split("/");
  while (base.length && target.length > 1 && base[0] === target[0]) {
    base.shift();
    target.shift();
  }
  return "../".repeat(base.length) + target.join("/");
}

const MEMBERS: Record<string, string[]> = {
  array: ["concat", "every", "filter", "find", "findIndex", "flatMap", "forEach", "includes", "indexOf", "join", "length", "map", "pop", "push", "reduce", "reverse", "shift", "slice", "some", "sort", "splice", "unshift"],
  text: ["endsWith", "padStart", "repeat", "replace", "replaceAll", "split", "startsWith", "toLowerCase", "toUpperCase", "trim"],
  element: ["addEventListener", "append", "appendChild", "children", "classList", "className", "closest", "dataset", "disabled", "focus", "getAttribute", "id", "innerHTML", "querySelector", "querySelectorAll", "remove", "removeEventListener", "setAttribute", "style", "textContent", "value"],
  event: ["currentTarget", "key", "preventDefault", "stopPropagation", "target"],
  promise: ["catch", "finally", "then"],
  response: ["json", "ok", "status"],
};
const PROPERTIES = new Set(["length", "children", "classList", "className", "dataset", "disabled", "id", "innerHTML", "style", "textContent", "value", "currentTarget", "key", "target", "ok", "status"]);
const MEMBER_OPTIONS: Completion[] = Object.entries(MEMBERS).flatMap(([detail, names]) =>
  names.map((label) => ({ label, detail, type: PROPERTIES.has(label) ? "property" : "method" })),
);

const GLOBALS = [
  "Array", "Boolean", "Date", "Error", "FormData", "Intl", "JSON", "Map", "Math", "Number", "Object", "Promise", "RegExp", "Set", "String", "URL",
  "URLSearchParams", "alert", "clearInterval", "clearTimeout", "console", "fetch", "isNaN", "parseFloat", "parseInt", "requestAnimationFrame",
  "setInterval", "setTimeout", "structuredClone",
];

let browserScope: Record<string, unknown> | null = null;
/** What the learner's page can use. It holds a blank document, so DALI's own page never shows up in suggestions. */
export function labScope(): Record<string, unknown> {
  if (browserScope) return browserScope;
  const scope: Record<string, unknown> = Object.create(null);
  const page = globalThis as unknown as Record<string, unknown>;
  for (const name of GLOBALS) if (name in page) scope[name] = page[name];
  scope.document = document.implementation.createHTMLDocument("");
  browserScope = scope;
  return scope;
}

const isInText = (name: string) => ["String", "TemplateString", "LineComment", "BlockComment", "RegExp"].includes(name);

const members: CompletionSource = (context) => {
  const before = context.matchBefore(/(?:[\w$]+|[)\]"'`])\??\.[\w$]*/);
  if (!before || /^\d/.test(before.text)) return null;
  const tree = syntaxTree(context.state);
  if (isInText(tree.resolveInner(context.pos, -1).name)) return null;
  const root = /^([\w$]+)\??\./.exec(before.text)?.[1];
  if (root && root in labScope()) return null;
  return { from: before.from + before.text.lastIndexOf(".") + 1, options: MEMBER_OPTIONS, validFor: /^[\w$]*$/ };
};

const list = (names: string[], detail: string, prefix = ""): Completion[] =>
  names.map((n) => ({ label: prefix + n, detail, type: "class", boost: 5 }));

type Files = () => LabFiles;

const namesInStrings = (files: Files): CompletionSource => (context) => {
  if (!["String", "TemplateString"].includes(syntaxTree(context.state).resolveInner(context.pos, -1).name)) return null;
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const word = /[.#]?[\w-]*$/.exec(before)![0];
  const from = context.pos - word.length;
  const { classes, ids } = labNames(files());
  const validFor = /^[.#]?[\w-]*$/;
  if (/\.getElementById\(\s*["'`][\w-]*$/.test(before)) return { from, options: list(ids, "id"), validFor };
  if (/\.classList\.\w+\(\s*["'`][\w-]*$/.test(before)) return { from, options: list(classes, "class"), validFor };
  if (/\.(?:querySelector|querySelectorAll|closest|matches)\(\s*["'`][^"'`]*$/.test(before)) {
    return { from, options: [...list(ids, "id", "#"), ...list(classes, "class", ".")], validFor };
  }
  return null;
};

const namesInSelectors = (files: Files): CompletionSource => (context) => {
  const word = context.matchBefore(/[.#][\w-]*/);
  if (!word) return null;
  for (let n = syntaxTree(context.state).resolveInner(context.pos, -1) as { name: string; parent: unknown } | null; n; n = n.parent as typeof n) {
    if (["Declaration", "Comment", "StringLiteral"].includes(n.name)) return null;
  }
  const { classes, ids } = labNames(files());
  const isClass = word.text[0] === ".";
  return { from: word.from + 1, options: isClass ? list(classes, "class") : list(ids, "id"), validFor: /^[\w-]*$/ };
};

const namesInAttributes = (files: Files, path: string): CompletionSource => (context) => {
  const tag = context.matchBefore(/<[^<>]*/)?.text;
  const open = tag && /\b(class|id|for|href|src)\s*=\s*(?:"([^"]*)|'([^']*))$/i.exec(tag);
  if (!open) return null;
  const typed = open[2] ?? open[3];
  const { classes, ids } = labNames(files());
  const attribute = open[1].toLowerCase();
  if (attribute === "class") {
    const word = /\S*$/.exec(typed)![0];
    return { from: context.pos - word.length, options: list(classes, "class"), validFor: /^[\w-]*$/ };
  }
  const from = context.pos - typed.length;
  if (attribute === "id" || attribute === "for") return { from, options: list(ids, "id"), validFor: /^[\w-]*$/ };
  const paths = Object.keys(files()).filter((p) => p !== path).map((p) => relativePath(path, p));
  return { from, options: list(paths, "file"), validFor: /^[\w./-]*$/ };
};

const scoped: CompletionSource = (context: CompletionContext): CompletionResult | null | Promise<CompletionResult | null> =>
  scopeCompletionSource(labScope())(context);

export function labCompletions(path: string, files: Files): Extension {
  return [
    ...[scoped, members, namesInStrings(files)].map((autocomplete) => javascriptLanguage.data.of({ autocomplete })),
    cssLanguage.data.of({ autocomplete: namesInSelectors(files) }),
    htmlLanguage.data.of({ autocomplete: namesInAttributes(files, path) }),
  ];
}
