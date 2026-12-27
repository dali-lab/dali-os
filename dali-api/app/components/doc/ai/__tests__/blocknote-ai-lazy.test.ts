import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const COMPONENTS = join(__dirname, "../../..");
const KIT = "doc/ai/blocknote-ai.tsx";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const files = sourceFiles(COMPONENTS).map((path) => ({
  name: relative(COMPONENTS, path),
  text: readFileSync(path, "utf8"),
}));

describe("BlockNote AI stays out of the editor bundle", () => {
  it("is imported from npm only by the kit", () => {
    const importers = files
      .filter(({ text }) => /from\s+["'](@blocknote\/xl-ai|ai|@ai-sdk\/[^"']+)["']/.test(text))
      .map(({ name }) => name);
    expect(importers).toEqual([KIT]);
  });

  it("reaches the kit only through a dynamic import", () => {
    const staticImporters = files
      .filter(({ text }) => /^import\s+(?!type\b)[^;]*from\s+["'][^"']*\/blocknote-ai["']/m.test(text))
      .map(({ name }) => name);
    expect(staticImporters).toEqual([]);
    expect(files.find(({ name }) => name === "doc/ai/use-blocknote-ai.ts")?.text).toContain('import("./blocknote-ai")');
  });
});
