import { parse, type Program, type Token } from "acorn";
import { findFile, isExternal, resolvePath } from "./lab-runtime";
import type { LabFiles } from "./types";

export interface Problem {
  from: number;
  to: number;
  severity: "error" | "warning";
  message: string;
}

/** Whether the browser accepts a CSS value; CSS.supports in the app. */
export type CssSupports = (property: string, value: string) => boolean;

const blank = (text: string) => text.replace(/[^\n]/g, " ");

// ─── JavaScript ──────────────────────────────────────────────────────────────

function parseJs(code: string, sourceType: "module" | "script", onToken?: Token[]): Program {
  return parse(code, { ecmaVersion: "latest", sourceType, allowHashBang: true, onToken });
}

/** The parser blames the end of the file, past any comments; the cause is an open bracket or the last real code. */
function unfinishedCode(tokens: Token[]): Problem | null {
  const open: Token[] = [];
  for (const t of tokens) {
    if (["(", "[", "{", "${"].includes(t.type.label)) open.push(t);
    else if ([")", "]", "}"].includes(t.type.label)) open.pop();
  }
  const bracket = open.at(-1);
  if (bracket) {
    return { from: bracket.start, to: bracket.end, severity: "error", message: `This ${bracket.type.label} is never closed.` };
  }
  const last = tokens.at(-1);
  return last ? { from: last.start, to: last.end, severity: "error", message: "This line isn't finished." } : null;
}

function lintJs(files: LabFiles, path: string, code: string): Problem[] {
  let program: Program;
  const moduleTokens: Token[] = [];
  const scriptTokens: Token[] = [];
  try {
    program = parseJs(code, "module", moduleTokens);
  } catch (moduleError) {
    try {
      program = parseJs(code, "script", scriptTokens);
    } catch (scriptError) {
      const isModule = /^\s*(import|export)\b/m.test(code);
      const err = (isModule ? moduleError : scriptError) as SyntaxError & { pos?: number };
      if (err.pos !== undefined && err.pos >= code.trimEnd().length) {
        const unfinished = unfinishedCode(isModule ? moduleTokens : scriptTokens);
        if (unfinished) return [unfinished];
      }
      const from = Math.min(err.pos ?? 0, Math.max(code.length - 1, 0));
      const message = `${err.message.replace(/ \(\d+:\d+\)$/, "")}.`;
      return [{ from, to: from + 1, severity: "error", message }];
    }
  }
  const problems: Problem[] = [];
  for (const node of program.body) {
    if (!("source" in node) || !node.source) continue;
    const spec = String(node.source.value);
    if (!/^[./]/.test(spec) || isExternal(spec)) continue;
    if (!findFile(files, resolvePath(path, spec))) {
      problems.push({ from: node.source.start, to: node.source.end, severity: "error", message: `${spec} isn't in this lab.` });
    }
  }
  return problems;
}

// ─── CSS ─────────────────────────────────────────────────────────────────────

const GROUP_RULES = /^@(-\w+-)?(media|supports|layer|container|keyframes|scope|starting-style)\b/i;

function lintDeclaration(raw: string, start: number, supports: CssSupports): Problem[] {
  const lead = raw.length - raw.trimStart().length;
  const text = raw.trim();
  if (!text || text.startsWith("@")) return [];
  const from = start + lead;
  const to = from + text.length;
  const colon = text.indexOf(":");
  if (colon <= 0) return [{ from, to, severity: "error", message: "Expected a property and a value, like color: red." }];
  const property = text.slice(0, colon).trim();
  const value = text.slice(colon + 1).trim();
  if (property.startsWith("--")) return [];
  const nextLine = /\n\s*[\w-]+\s*:/.exec(value);
  if (nextLine) {
    const end = text.indexOf(value, colon + 1) + nextLine.index;
    return [{ from: from + end - 1, to: from + end, severity: "error", message: "Missing ; at the end of this line." }];
  }
  if (!value) return [{ from, to, severity: "error", message: `${property} needs a value.` }];
  if (property.startsWith("-")) return [];
  if (!supports(property, "initial")) {
    return [{ from, to: from + property.length, severity: "warning", message: `${property} isn't a CSS property.` }];
  }
  const plain = value.replace(/\s*!important$/i, "");
  if (/var\(|env\(|(^|[\s,(])-(webkit|moz|ms)-/i.test(plain) || supports(property, plain)) return [];
  return [{ from: to - value.length, to, severity: "warning", message: `"${plain}" isn't a valid value for ${property}.` }];
}

function lintCss(source: string, supports: CssSupports): Problem[] {
  const problems: Problem[] = [];
  const code = source.replace(/\/\*[\s\S]*?(\*\/|$)/g, (comment, end: string, at: number) => {
    if (!end) problems.push({ from: at, to: at + 2, severity: "error", message: "This comment is never closed. Add */." });
    return blank(comment);
  });
  const open: { at: number; kind: "group" | "declarations" | "descriptors" }[] = [];
  let start = 0;
  let parens = 0;

  const flush = (end: number) => {
    const text = code.slice(start, end);
    const kind = open.at(-1)?.kind;
    if (kind === "declarations") problems.push(...lintDeclaration(text, start, supports));
    else if (kind !== "descriptors" && text.trim() && !text.trim().startsWith("@")) {
      const from = start + text.length - text.trimStart().length;
      problems.push({ from, to: start + text.trimEnd().length, severity: "error", message: "Expected a { after this selector." });
    }
  };

  for (let i = 0; i < code.length; i += 1) {
    const c = code[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < code.length && code[j] !== c && code[j] !== "\n") j += code[j] === "\\" ? 2 : 1;
      if (code[j] !== c) problems.push({ from: i, to: Math.min(j, code.length), severity: "error", message: `Missing closing ${c}.` });
      i = j;
    } else if (c === "(") parens += 1;
    else if (c === ")") parens = Math.max(0, parens - 1);
    else if (c === "{") {
      const prelude = code.slice(start, i).trim();
      if (!prelude) problems.push({ from: i, to: i + 1, severity: "error", message: "This { needs a selector before it." });
      const nested = open.at(-1)?.kind === "declarations";
      const kind = GROUP_RULES.test(prelude)
        ? nested
          ? "declarations"
          : "group"
        : prelude.startsWith("@")
          ? "descriptors"
          : "declarations";
      open.push({ at: i, kind });
      start = i + 1;
      parens = 0;
    } else if (c === "}") {
      flush(i);
      if (!open.pop()) problems.push({ from: i, to: i + 1, severity: "error", message: "This } has no matching {." });
      start = i + 1;
      parens = 0;
    } else if (c === ";" && parens === 0) {
      flush(i);
      start = i + 1;
    }
  }
  if (open.length === 0) flush(code.length);
  for (const { at } of open) problems.push({ from: at, to: at + 1, severity: "error", message: "This { is never closed. Add a }." });
  return problems;
}

// ─── HTML ────────────────────────────────────────────────────────────────────

const VOID_TAGS = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
const OPTIONAL_CLOSE = new Set("html head body p li dt dd option optgroup tr td th thead tbody tfoot colgroup rt rp".split(" "));
const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);
const TAG = /<!--[\s\S]*?(-->|$)|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)(>?)/g;
const ATTRIBUTE = /([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;
const FILE_ATTRIBUTES: Record<string, string> = { link: "href", script: "src", img: "src", a: "href" };

const shift = (problems: Problem[], by: number) => problems.map((p) => ({ ...p, from: p.from + by, to: p.to + by }));

function lintHtml(files: LabFiles, path: string, code: string, supports: CssSupports): Problem[] {
  const problems: Problem[] = [];
  const open: { tag: string; from: number; to: number }[] = [];
  const ids = new Set<string>();
  const add = (from: number, to: number, message: string, severity: Problem["severity"] = "error") =>
    problems.push({ from, to, severity, message });
  const unclosed = (el: (typeof open)[number]) => {
    if (!OPTIONAL_CLOSE.has(el.tag)) add(el.from, el.to, `<${el.tag}> is never closed. Add </${el.tag}>.`);
  };

  TAG.lastIndex = 0;
  for (let m = TAG.exec(code); m; m = TAG.exec(code)) {
    const from = m.index;
    if (m[3] === undefined) {
      if (!m[1]) add(from, from + 4, "This comment is never closed. Add -->.");
      continue;
    }
    const tag = m[3].toLowerCase();
    const nameEnd = from + 1 + m[2].length + tag.length;
    if (!m[5]) {
      const quote = /["']/.test(code[TAG.lastIndex] ?? "");
      add(from, nameEnd, quote ? `<${m[2]}${tag}> has a quote that is never closed.` : `<${m[2]}${tag} is missing its closing >.`);
      if (quote) break;
    }

    if (m[2]) {
      const at = open.map((el) => el.tag).lastIndexOf(tag);
      if (at === -1) add(from, nameEnd, `</${tag}> has no opening <${tag}>.`);
      else open.splice(at).slice(1).forEach(unclosed);
      continue;
    }

    const attrs = new Map<string, { value: string; from: number; to: number }>();
    const attrStart = nameEnd;
    for (const a of m[4].matchAll(ATTRIBUTE)) {
      attrs.set(a[1].toLowerCase(), { value: a[2] ?? a[3] ?? a[4] ?? "", from: attrStart + a.index, to: attrStart + a.index + a[0].length });
    }
    const id = attrs.get("id");
    if (id?.value) {
      if (ids.has(id.value)) add(id.from, id.to, `The id "${id.value}" is already used on this page.`, "warning");
      ids.add(id.value);
    }
    if (tag === "img" && !attrs.has("alt")) {
      add(from, nameEnd, "Add an alt that describes this image, or alt=\"\" if it is decoration.", "warning");
    }
    const ref = FILE_ATTRIBUTES[tag] && attrs.get(FILE_ATTRIBUTES[tag]);
    const target = ref && ref.value.split(/[?#]/)[0];
    if (ref && target && !/^([a-z][\w+.-]*:|\/\/)/i.test(target) && !findFile(files, resolvePath(path, target))) {
      add(ref.from, ref.to, `${target} isn't in this lab.`, tag === "a" || tag === "img" ? "warning" : "error");
    }

    if (VOID_TAGS.has(tag) || !m[5]) continue;
    const foreign = tag === "svg" || tag === "math" || open.some((el) => el.tag === "svg" || el.tag === "math");
    if (foreign && m[4].trimEnd().endsWith("/")) continue;
    if (RAW_TEXT.has(tag) && !foreign) {
      const start = TAG.lastIndex;
      const close = new RegExp(`</${tag}\\s*>`, "i").exec(code.slice(start));
      if (!close) {
        add(from, nameEnd, `<${tag}> is never closed. Add </${tag}>.`);
        break;
      }
      const body = code.slice(start, start + close.index);
      const type = attrs.get("type")?.value ?? "";
      if (tag === "style") problems.push(...shift(lintCss(body, supports), start));
      if (tag === "script" && !attrs.has("src") && /^(|module|text\/javascript)$/i.test(type)) {
        problems.push(...shift(lintJs(files, path, body), start));
      }
      TAG.lastIndex = start + close.index + close[0].length;
      continue;
    }
    open.push({ tag, from, to: nameEnd });
  }
  open.forEach(unclosed);
  return problems;
}

// ─── Files ───────────────────────────────────────────────────────────────────

function lintJson(code: string): Problem[] {
  if (!code.trim()) return [];
  try {
    JSON.parse(code);
    return [];
  } catch (err) {
    const at = Number(/position (\d+)/.exec((err as Error).message)?.[1] ?? code.length - 1);
    const from = Math.max(0, Math.min(at, code.length - 1));
    return [{ from, to: from + 1, severity: "error", message: "This isn't valid JSON. Check for a missing or extra comma or quote." }];
  }
}

export function lintFile(files: LabFiles, path: string, supports: CssSupports): Problem[] {
  const code = files[path] ?? "";
  const problems = /\.html?$/i.test(path)
    ? lintHtml(files, path, code, supports)
    : /\.css$/i.test(path)
      ? lintCss(code, supports)
      : /\.m?js$/i.test(path)
        ? lintJs(files, path, code)
        : /\.json$/i.test(path)
          ? lintJson(code)
          : [];
  return problems.sort((a, b) => a.from - b.from);
}

export function lintFiles(files: LabFiles, supports: CssSupports): Record<string, Problem[]> {
  return Object.fromEntries(Object.keys(files).map((path) => [path, lintFile(files, path, supports)]));
}
