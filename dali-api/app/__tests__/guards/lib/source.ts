import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";

export const API_ROOT = resolve(import.meta.dirname, "../../../..");
export const APP_ROOT = join(API_ROOT, "app");

const SKIPPED_DIRS = new Set(["__tests__", "generated", "node_modules", "test-utils"]);

export function isTestFile(path: string): boolean {
  return /\.test\.tsx?$/.test(path) || /(^|\/)__tests__\//.test(path);
}

/** Every non-test `.ts` / `.tsx` source under `dir`, as sorted paths relative to `app/`. */
export function appSourceFiles(dir = APP_ROOT): string[] {
  const walk = (current: string): string[] =>
    readdirSync(current).flatMap((name) => {
      const path = join(current, name);
      if (statSync(path).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : walk(path);
      return /\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) && !isTestFile(name) ? [path] : [];
    });
  return walk(dir)
    .map((path) => relative(APP_ROOT, path).split("\\").join("/"))
    .sort();
}

const textCache = new Map<string, string>();

export function readAppFile(appPath: string): string {
  let text = textCache.get(appPath);
  if (text === undefined) {
    text = readFileSync(join(APP_ROOT, appPath), "utf8");
    textCache.set(appPath, text);
  }
  return text;
}

export type AppFile = { f: string; src: string };

let appFiles: AppFile[] | undefined;

/** The app's `.ts` and `.tsx` sources with their text, read once per test file. */
export function appFilesWithText(ext = /\.tsx?$/, skip = /^$/): AppFile[] {
  appFiles ??= appSourceFiles().map((f) => ({ f, src: readAppFile(f) }));
  return appFiles.filter(({ f }) => ext.test(f) && !skip.test(f));
}

const astCache = new Map<string, ts.SourceFile>();

export function parseAppFile(appPath: string): ts.SourceFile {
  let sf = astCache.get(appPath);
  if (!sf) {
    sf = ts.createSourceFile(
      appPath,
      readAppFile(appPath),
      ts.ScriptTarget.Latest,
      true,
      appPath.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    astCache.set(appPath, sf);
  }
  return sf;
}

/** Resolve an import specifier written in `fromAppPath` to a path relative to `app/`, or null for packages. */
export function resolveAppImport(fromAppPath: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("~/")) base = specifier.slice(2);
  else if (specifier.startsWith(".")) base = join(fromAppPath, "..", specifier).split("\\").join("/");
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    const full = join(APP_ROOT, candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
  }
  return null;
}

/** Compare a computed offender list with its checked-in baseline, in both directions. */
export function diffAgainstBaseline(actual: Iterable<string>, baseline: Iterable<string>) {
  const actualSet = new Set(actual);
  const baselineSet = new Set(baseline);
  return {
    added: [...actualSet].filter((entry) => !baselineSet.has(entry)).sort(),
    fixed: [...baselineSet].filter((entry) => !actualSet.has(entry)).sort(),
  };
}

export function isSortedUnique(entries: readonly string[]): boolean {
  return entries.every((entry, i) => i === 0 || entries[i - 1] < entry);
}
