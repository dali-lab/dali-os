import { describe, expect, it } from "vitest";
import { appSourceFiles, parseAppFile, readAppFile } from "./lib/source";
import { userRelationFields, wholeUserRows } from "./lib/user-relations";
import { NOT_A_QUERY } from "./whole-user-rows.allowlist";
import baseline from "./whole-user-rows.baseline.json";

const GUIDE = "See /docs/contributing/security-guards (app/docs/pages/contributing/security-guards.md).";

const relations = userRelationFields();
const names = [...relations].join("|");
const CANDIDATE = new RegExp(`\\b(${names})["']?\\s*:\\s*(true\\b|\\{[^{}]*\\binclude\\s*:)`);

const files = appSourceFiles();
const found: Record<string, Record<string, number>> = {};
const lines: Record<string, string[]> = {};
const seenFlags = new Set<string>();
for (const file of files) {
  if (!CANDIDATE.test(readAppFile(file))) continue;
  for (const hit of wholeUserRows(parseAppFile(file), relations)) {
    if (NOT_A_QUERY[file]?.[hit.relation]) {
      seenFlags.add(`${file} ${hit.relation}`);
      continue;
    }
    found[file] ??= {};
    found[file][hit.relation] = (found[file][hit.relation] ?? 0) + 1;
    (lines[`${file} ${hit.relation}`] ??= []).push(`app/${file}:${hit.line}`);
  }
}

const allowedCounts: Record<string, Record<string, number>> = baseline;

describe("whole user rows", () => {
  it("reads the schema and the app sources", () => {
    expect(relations.has("user")).toBe(true);
    expect(relations.size).toBeGreaterThan(20);
    expect(files.length).toBeGreaterThan(1500);
  });

  it("has no new query that loads a whole User row through a relation", () => {
    const added = Object.entries(found).flatMap(([file, counts]) =>
      Object.entries(counts)
        .filter(([relation, count]) => count > (allowedCounts[file]?.[relation] ?? 0))
        .map(([relation]) => `${relation}: true at ${lines[`${file} ${relation}`].join(", ")}`),
    );
    expect(
      added,
      [
        "These queries load a whole User row, every column of it, through a relation.",
        "Whatever the query returns tends to reach a loader, an API response or an MCP result, so pick the fields instead:",
        "  user: { select: { id: true, fullName: true } }",
        "USER_NAME_SELECT and the other shapes in app/lib/prisma-shapes.ts cover the common cases.",
        "If the line is not a Prisma query at all, add it to NOT_A_QUERY in app/__tests__/guards/whole-user-rows.allowlist.ts with a reason.",
        "Do not add the file to whole-user-rows.baseline.json: that file only shrinks.",
        GUIDE,
      ].join("\n"),
    ).toEqual([]);
  });

  it("keeps the baseline free of queries that are now narrowed", () => {
    const fixed = Object.entries(allowedCounts).flatMap(([file, counts]) =>
      Object.entries(counts)
        .filter(([relation, count]) => count > (found[file]?.[relation] ?? 0))
        .map(([relation, count]) => `${file} ${relation}: baseline ${count}, now ${found[file]?.[relation] ?? 0}`),
    );
    expect(
      fixed,
      "These queries no longer load a whole User row. Lower or remove their entries in app/__tests__/guards/whole-user-rows.baseline.json.",
    ).toEqual([]);
    const staleFlags = Object.entries(NOT_A_QUERY).flatMap(([file, flags]) =>
      Object.keys(flags)
        .map((relation) => `${file} ${relation}`)
        .filter((entry) => !seenFlags.has(entry)),
    );
    expect(staleFlags, "These entries in whole-user-rows.allowlist.ts no longer match anything. Remove them.").toEqual([]);
    const keys = Object.keys(allowedCounts);
    expect(keys, "Keep whole-user-rows.baseline.json sorted by file.").toEqual([...keys].sort());
  });
});
