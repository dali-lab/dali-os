import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";

const APP = resolve(__dirname, "../..");

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || name === "generated" || /\.test\.tsx?$/.test(name)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });
}
const FILES = sources().map((f) => ({ f, src: readFileSync(join(APP, f), "utf8") }));
const offenders = (re: RegExp, skip = /^$/) => FILES.filter(({ f, src }) => !skip.test(f) && re.test(src)).map(({ f }) => f);

describe("the accent", () => {
  it("is a fill, and its ink is for text, lines and thin washes", () => {
    expect(
      offenders(/(?<![\w-])(text|border|ring|outline|decoration|stroke|caret|divide)(-([trblxyse]|offset))?-os-accent(?![\w-])/, /empty-state\//),
    ).toEqual([]);
    expect(offenders(/(?<![\w-])bg-os-accent\/(5|10|15|20|25)(?!\d)/)).toEqual([]);
  });

  it("needs no patch in app.css", () => {
    expect(APP_CSS).not.toMatch(/html:root \.(text|border|bg)-/);
  });
});
