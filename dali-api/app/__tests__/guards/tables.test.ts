import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";

const APP = resolve(__dirname, "../..");

/** Tables that aren't lists of records: authored text, a thumbnail, a heat grid, printed and mailed output. */
const NOT_RECORDS =
  /^(components\/(ui\/Table|Markdown|docs\/|doc\/|slides\/|drive\/spaces\/RecentPreview)|hiring\/components\/lead-cycle\/InterviewCoverage|email\/lib|lib\/|generated\/)/;

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || /\.test\.tsx?$/.test(name) || NOT_RECORDS.test(rel)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return name.endsWith(".tsx") ? [rel] : [];
  });
}
const FILES = sources().map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }));

describe("tables", () => {
  it("are all the shared Table", () => {
    expect(FILES.filter(({ src }) => /<table[\s>]/.test(src)).map(({ f }) => f)).toEqual([]);
    expect(FILES.filter(({ src }) => /<Table[\s>]/.test(src)).length).toBeGreaterThan(25);
  });

  it("leave padding, type size and lines to it", () => {
    const own = FILES.flatMap(({ f, src }) =>
      [...src.matchAll(/<(?:th|td|thead|tr)\b[^>]*className="([^"]*)"/g)]
        .filter(([, cls]) => /(?<![\w:-])(p[xy]?-\d|text-(xs|sm|base)|uppercase|border-[tb](?![\w-])|divide-y)/.test(cls))
        .map(([, cls]) => `${f}: ${cls}`),
    );
    expect(own).toEqual([]);
  });

  it("fill a pinned cell, so columns scroll under it unseen", () => {
    expect(APP_CSS).toMatch(/\.os-table \.sticky \{\s*background-color: var\(--color-card\);/);
  });

  it("sort through SortableTh", () => {
    expect(FILES.filter(({ f, src }) => /aria-sort=/.test(src) && f !== "components/ui/SortableTh.tsx").map(({ f }) => f)).toEqual([]);
  });
});
