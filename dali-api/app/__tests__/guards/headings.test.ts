import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const APP = resolve(__dirname, "../..");
// Slides, print and email are other surfaces, and the games keep their own look.
const OWN_LOOK = /^(components\/slides\/(deck|pptx)|components\/home\/(landing|baker)\/|components\/alumni-game|email\/lib\/member-frame|lib\/pdf\/|routes\/dev-login|routes\/link\.tsx)/;

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || name === "generated" || /\.test\.tsx?$/.test(name)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return /\.(tsx?|css)$/.test(name) ? [rel] : [];
  });
}

describe("headings and labels", () => {
  it("are sentence case: nothing turns text into capitals", () => {
    const found = sources()
      .filter((f) => !OWN_LOOK.test(f))
      .filter((f) => /["'` ]uppercase["'` ]|text-transform: uppercase/.test(readFileSync(join(APP, f), "utf8")));
    expect(found).toEqual([]);
  });
});
