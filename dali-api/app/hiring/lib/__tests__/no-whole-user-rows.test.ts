import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOTS = ["app/hiring/routes", "app/hiring/lib", "app/mcp/tools/hiring"];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const WHOLE_USER_RELATION = /\b(user|createdBy|madeBy|openedBy|signedBy|uploadedBy)\s*:\s*true\b/;

describe("hiring payloads", () => {
  const files = ROOTS.flatMap(sourceFiles);

  it("scans the hiring sources", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it("never include a whole User row through a relation", () => {
    const offenders = files.flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => (WHOLE_USER_RELATION.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(offenders).toEqual([]);
  });
});
