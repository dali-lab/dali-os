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

describe("one name per color", () => {
  /** Drawn on guest booking pages too, outside the shell, where the semantic names are the brand's. */
  const OUTSIDE_THE_SHELL = /^(booking\/(components\/guest|routes\/book\.)|components\/ui\/(floating\/|CodeInput))/;

  it("is the semantic one where there is one", () => {
    expect(
      offenders(/(?<![\w-])(?!rounded)[a-z]+(-[a-z]+)?-os-(card|fg|grey|container|bg|raised|red|focus)(?![\w-])/, OUTSIDE_THE_SHELL),
    ).toEqual([]);
  });

  it("is mapped onto the os palette inside the shell", () => {
    const shell = APP_CSS.slice(APP_CSS.indexOf("html.os-shell {"));
    for (const [name, os] of Object.entries({
      background: "bg", card: "card", popover: "raised", muted: "container", border: "container",
      foreground: "fg", "muted-foreground": "grey", destructive: "red", ring: "focus",
    }))
      expect(shell).toContain(`--color-${name}: var(--color-os-${os});`);
  });
});

describe("cards", () => {
  it("are never glass; only a toolbar over a moving canvas is", () => {
    expect(offenders(/(?<![\w-])os-glass/).sort()).toEqual([
      "journeys/components/graph/GraphCanvas.tsx",
      "journeys/components/studio/canvas/CanvasToolbar.tsx",
    ]);
  });

  it("don't zoom their picture on hover", () => {
    expect(offenders(/group-hover:scale-\[1\.0/)).toEqual([]);
  });
});
