import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";
import { appFilesWithText } from "./lib/source";


/** Tables that aren't lists of records: authored text, a thumbnail, a heat grid, printed and mailed output. */
const NOT_RECORDS =
  /^(components\/(ui\/Table|Markdown|docs\/|doc\/|slides\/|drive\/spaces\/RecentPreview)|hiring\/components\/lead-cycle\/InterviewCoverage|email\/lib|lib\/|generated\/)/;
const FILES = appFilesWithText(/\.tsx$/, NOT_RECORDS);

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

  it("center a checkbox on its row", () => {
    expect(APP_CSS).toMatch(/\.os-table :is\(th, td\) > label:has\(> span > \.dali-check\) \{\s*display: flex;/);
  });

  it("fill a pinned cell, so columns scroll under it unseen", () => {
    expect(APP_CSS).toMatch(/\.os-table \.sticky \{\s*background-color: var\(--color-card\);/);
  });

  it("keep 44px rows in the task list and the outline, and 36px ones in tables you scan", () => {
    const dense = FILES.filter(({ src }) => /<Table\b[^>]*\bdense\b/.test(src)).map(({ f }) => f);
    expect(dense.filter((f) => !/^(admin\/|components\/(infra|developer)\/|routes\/help)/.test(f))).toEqual([]);
  });

  it("sort through SortableTh", () => {
    expect(FILES.filter(({ f, src }) => /aria-sort=/.test(src) && f !== "components/ui/SortableTh.tsx").map(({ f }) => f)).toEqual([]);
  });
});
