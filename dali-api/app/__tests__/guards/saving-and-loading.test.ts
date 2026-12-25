import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const APP = resolve(__dirname, "../..");
const OWN_LOOK = /^(generated\/|email\/lib|components\/(slides|alumni-|home\/landing|ui\/(Skeleton|SaveStatus|SaveBar|Button)))/;

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || /\.test\.tsx?$/.test(name) || OWN_LOOK.test(rel)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return name.endsWith(".tsx") ? [rel] : [];
  });
}
const FILES = sources().map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }));
const having = (re: RegExp) => FILES.filter(({ src }) => re.test(src)).map(({ f }) => f);

describe("saving", () => {
  it("a button keeps its words while it works", () => {
    const swapped = FILES.flatMap(({ f, src }) =>
      [...src.matchAll(/<Button\b(?:[^<]|<(?!\/Button>))*?<\/Button>/g)]
        .filter(([b]) => /\? ?["'`](Saving|Sending|Creating|Adding|Deleting|Removing|Submitting|Uploading|Posting|Publishing|Updating|Moving|Exporting)\b/.test(b))
        .map(() => f),
    );
    expect(swapped).toEqual([]);
  });

  it("unsaved changes are the SaveBar's to say", () => {
    expect(having(/>\s*Unsaved changes\s*</)).toEqual(["forms/components/ResponseEditor.tsx"]);
  });

  it("autosave speaks through SaveStatus", () => {
    expect(having(/"(Autosaved|Save error|Couldn't save)"/)).toEqual([]);
  });
});

describe("loading", () => {
  it("lists and panels show placeholder rows, not a line of text", () => {
    expect(having(/>\s*Loading[^<{]*(…|\.\.\.)\s*</)).toEqual([]);
  });

  it("placeholders are the one Skeleton", () => {
    expect(having(/animate-pulse[^"]*(rounded-(md|lg)|h-\d+ w-)/)).toEqual([]);
  });
});
