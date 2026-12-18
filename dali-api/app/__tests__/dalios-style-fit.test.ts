import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "Looks like dali.os" static style-fit check.
 * Scans only the lines you added (vs origin/staging, plus uncommitted and untracked files) in app/**\/*.tsx.
 * No-op on a clean tree. Escape hatch for a justified line: put `style-fit-ignore` in a comment on that line.
 * Override the file list: STYLE_FIT_FILES=app/a.tsx,app/b.tsx (scans the whole of each file).
 */

const apiRoot = join(import.meta.dirname, "..", "..");

type Violation = { rule: string; line: number; text: string; hint: string };
type Scope = { file: string; added: Set<number> | "all" };

const PALETTES =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const COLOR_UTIL = "bg|text|border|ring|fill|stroke|from|to|via|divide|outline|decoration|shadow|accent|caret";

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;
const lineText = (text: string, line: number) => (text.split("\n")[line - 1] ?? "").trim();
const isIgnored = (text: string, line: number) => lineText(text, line).includes("style-fit-ignore");
const isComment = (l: string) => /^(\/\/|\/\*|\*)/.test(l);

/** Strings a human reads: JSX text and the copy-bearing attributes. */
function copyStrings(text: string): { value: string; index: number }[] {
  const out: { value: string; index: number }[] = [];
  const attr = /\b(?:label|title|aria-label|placeholder|description|tooltip|alt|emptyLabel|helper)=(?:"([^"\n]*)"|'([^'\n]*)'|\{\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`\n$]*)`)\s*\})/g;
  for (const m of text.matchAll(attr)) {
    out.push({ value: m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? "", index: m.index });
  }
  for (const m of text.matchAll(/>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</g)) {
    if (/=>|\bconst\b|\breturn\b|[;=]/.test(m[1])) continue;
    out.push({ value: m[1], index: m.index + 1 });
  }
  return out;
}

const WORD = /^[A-Z][a-z]+$/;
function titleCased(value: string): boolean {
  const words = value.trim().split(/\s+/);
  if (words.length < 3) return false;
  const caps = words.slice(1).filter((w) => WORD.test(w));
  return caps.length >= 2 && caps.length >= (words.length - 1) * 0.6;
}

const TEXT_ON_FILL: { fill: RegExp; bad: RegExp; hint: string }[] = [
  {
    fill: /^bg-os-accent$/,
    bad: /^text-(os-bg|os-card|os-fg|os-grey|os-muted|os-accent|os-accent-ink|white|black|foreground|primary-foreground)$/,
    hint: "bg-os-accent is a pastel fill: the label must be text-os-on-accent (guide 2.2)",
  },
  {
    fill: /^bg-os-accent-ink$/,
    bad: /^text-(os-accent|os-accent-ink|os-grey|os-muted)$/,
    hint: "bg-os-accent-ink is a solid ink fill: use text-os-bg for the label",
  },
  {
    fill: /^bg-os-(green|amber|red)$/,
    bad: /^text-(white|os-fg|os-grey|os-muted|os-accent|os-accent-ink|os-green|os-amber|os-red)$/,
    hint: "solid green/amber/red are pastel in dark mode: use text-os-bg for the label, or a wash (bg-os-green/15) with the same-hue text",
  },
  {
    fill: /^bg-os-(bg|card|well|container|nav)$/,
    bad: /^text-os-(bg|card|well|container|nav)$/,
    hint: "surface text on a surface fill is invisible: use text-os-fg or text-os-grey",
  },
];

export function checkSource(text: string, scope: Set<number> | "all" = "all"): Violation[] {
  const out: Violation[] = [];
  const inScope = (line: number) => (scope === "all" || scope.has(line)) && !isIgnored(text, line) && !isComment(lineText(text, line));
  const add = (rule: string, index: number, hint: string, snippet?: string) => {
    const line = lineOf(text, index);
    if (inScope(line)) out.push({ rule, line, text: snippet ?? lineText(text, line), hint });
  };

  for (const m of text.matchAll(/["'`(\s:,]((?:#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4}))\b|(?:rgba?|hsla?|oklch|oklab)\()/g)) {
    add("no-hardcoded-color", m.index + 1, "Use an os-* token (text-os-grey, bg-os-card, var(--color-os-accent)); see app/app.css and STYLE_GUIDE.md section 2", m[1]);
  }

  for (const m of text.matchAll(new RegExp(`(?<![\\w:-])(?:[a-z-]+:)*((?:${COLOR_UTIL})-(?:${PALETTES})-\\d{2,3}(?:/\\d+)?)\\b`, "g"))) {
    add("no-raw-tailwind-palette", m.index, "Raw Tailwind palette colors skip light/dark mode and the section tone: use an os-* token", m[1]);
  }
  for (const m of text.matchAll(/(?<![\w:-])(?:[a-z-]+:)*((?:bg|text|border)-(?:white|black)(?:\/\d+)?)(?![\w-])/g)) {
    add("no-raw-tailwind-palette", m.index, "bg-white / text-white / bg-black are not themed: use os-* tokens (label on an accent fill is text-os-on-accent)", m[1]);
  }

  for (const { value, index } of copyStrings(text)) {
    if (/[—–]/.test(value) && value.trim() !== "—") {
      add("no-em-dash", index, "No em or en dashes in UI strings: use a period or comma", value);
    }
    if (titleCased(value)) {
      add("sentence-case", index, "Sentence case for titles, buttons and captions (guide section 9)", value);
    }
    if (/[A-Z]{4,}(?:\s+[A-Z]{3,})+/.test(value) && !/\b(?:API|URL|PDF|CSV|SMS|DALI|CE|FAQ)\b/.test(value)) {
      add("sentence-case", index, "Do not type copy in ALL CAPS: the eyebrow class uppercases it", value);
    }
  }

  const BARE = /<(div|span|li|td|tr|p|section|article|label|img|svg)\b((?:=>|[^>])*?)\bonClick=/g;
  for (const m of text.matchAll(BARE)) {
    const tag = text.slice(m.index, m.index + 400);
    if (m[1] === "label" && /htmlFor|<input/.test(tag)) continue;
    add("use-shared-primitives", m.index, `<${m[1]} onClick> is not keyboard reachable and does not look clickable: use Button, IconButton, ToggleChip, Segmented or a <Link>`, `<${m[1]} onClick=...>`);
  }

  for (const m of text.matchAll(/<button\b((?:=>|[^>])*)>\s*<([A-Z]\w*)\b(?:=>|[^>])*\/>\s*<\/button>/g)) {
    if (!/aria-label|aria-labelledby|\btitle=/.test(m[1])) {
      add("icon-button-label", m.index, "Icon-only buttons need an accessible name: use IconButton (label becomes the tooltip) or add aria-label", `<button><${m[2]} /></button>`);
    }
  }
  for (const m of text.matchAll(/<IconButton\b((?:=>|[^>])*?)\/?>/g)) {
    if (!/\blabel=/.test(m[1]) && !/\{\.\.\./.test(m[1])) {
      add("icon-button-label", m.index, "IconButton requires a label", "<IconButton> without label");
    }
  }

  for (const m of text.matchAll(/(["'`])((?:(?!\1)[^\\\n])*)\1/g)) {
    if (!/(?:^|\s)bg-os-/.test(m[2])) continue;
    const tokens = m[2].split(/\s+/).filter((t) => t && !t.includes(":") && !/\/\d+$/.test(t));
    for (const rule of TEXT_ON_FILL) {
      const fill = tokens.find((t) => rule.fill.test(t));
      const bad = fill && tokens.find((t) => rule.bad.test(t));
      if (fill && bad) add("text-on-fill-contrast", m.index, `${bad} on ${fill}: ${rule.hint}`, `${fill} + ${bad}`);
    }
  }

  return out.sort((a, b) => a.line - b.line);
}

function sh(cmd: string): string {
  return execSync(cmd, { cwd: apiRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
}

const UI_FILE = /^app\/.*\.tsx$/;
const SKIP = /(?:\.test|\.dom\.test|\.spec)\.tsx$|(?:^|\/)__tests__\//;

function changedScopes(): Scope[] {
  const override = process.env.STYLE_FIT_FILES;
  if (override) {
    return override.split(",").map((f) => f.trim()).filter(Boolean).map((file) => ({ file, added: "all" as const }));
  }
  let base: string;
  try {
    base = sh("git merge-base origin/staging HEAD").trim();
  } catch {
    return [];
  }
  const scopes = new Map<string, Scope>();
  let file = "";
  for (const row of sh(`git diff -U0 --no-color --relative ${base} -- app`).split("\n")) {
    if (row.startsWith("+++ ")) {
      file = row.startsWith("+++ b/") ? row.slice(6) : "";
      if (file && UI_FILE.test(file) && !SKIP.test(file)) scopes.set(file, { file, added: new Set() });
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(row);
    const scope = scopes.get(file);
    if (hunk && scope && scope.added !== "all") {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let i = 0; i < count; i++) scope.added.add(start + i);
    }
  }
  for (const f of sh("git ls-files -o --exclude-standard -- app").split("\n").filter(Boolean)) {
    if (UI_FILE.test(f) && !SKIP.test(f)) scopes.set(f, { file: f, added: "all" });
  }
  return [...scopes.values()];
}

describe("rule engine catches known-bad snippets", () => {
  const rules = (src: string) => [...new Set(checkSource(src).map((v) => v.rule))];
  it("flags hardcoded colors", () => {
    expect(rules(`const a = <div style={{ color: "#fff" }} />;`)).toContain("no-hardcoded-color");
    expect(rules(`const a = <div style={{ background: "rgba(0,0,0,.5)" }} />;`)).toContain("no-hardcoded-color");
  });
  it("flags raw palette classes", () => {
    expect(rules(`const a = <div className="bg-red-500 hover:text-yellow-200" />;`)).toContain("no-raw-tailwind-palette");
    expect(rules(`const a = <div className="text-white" />;`)).toContain("no-raw-tailwind-palette");
  });
  it("flags em dashes and title case but allows a bare dash cell", () => {
    expect(rules(`const a = <p>Saved — nice work</p>;`)).toContain("no-em-dash");
    expect(rules(`const a = <Button label="Open Full Page Now" />;`)).toContain("sentence-case");
    expect(rules(`const a = <td>—</td>;`)).toEqual([]);
    expect(rules(`const a = <Button label="Open full page" />;`)).toEqual([]);
  });
  it("flags clickable divs and unlabeled icon buttons", () => {
    expect(rules(`const a = <div onClick={go}>x</div>;`)).toContain("use-shared-primitives");
    expect(rules(`const a = <button onClick={go}><X className="h-4" /></button>;`)).toContain("icon-button-label");
    expect(rules(`const a = <button aria-label="Close" onClick={go}><X /></button>;`)).toEqual([]);
  });
  it("flags unreadable text on fills and passes the token pair", () => {
    expect(rules(`const a = "bg-os-accent text-white";`)).toContain("text-on-fill-contrast");
    expect(rules(`const a = "bg-os-accent text-os-bg";`)).toContain("text-on-fill-contrast");
    expect(rules(`const a = "bg-os-accent text-os-on-accent";`)).toEqual([]);
    expect(rules(`const a = "bg-os-accent/15 text-os-accent-ink";`)).toEqual([]);
  });
  it("honours style-fit-ignore", () => {
    expect(rules(`const a = "#fff"; // style-fit-ignore`)).toEqual([]);
  });
});

describe("dali.os style fit (changed UI files)", () => {
  const scopes = changedScopes().filter((s) => existsSync(join(apiRoot, s.file)));

  it("scans only the lines changed against origin/staging", () => {
    const all = scopes.flatMap(({ file, added }) =>
      checkSource(readFileSync(join(apiRoot, file), "utf8"), added).map((v) => ({ file, ...v })),
    );
    const report = all.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.text}\n    -> ${v.hint}`).join("\n");
    expect(all, `\nStyle-fit violations in ${scopes.length} changed file(s):\n${report}\n`).toEqual([]);
  });
});
