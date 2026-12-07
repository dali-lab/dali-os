import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(import.meta.dirname, "..", "app.css"), "utf8");

function keyframes(name: string): string {
  const start = css.indexOf(`@keyframes ${name} {`);
  expect(start).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error(`unterminated @keyframes ${name}`);
}

describe("enter animations", () => {
  it.each(["fade-rise", "bar-pop"])("%s lets go of its transform when it ends", (name) => {
    expect(css).toMatch(new RegExp(`--animate-${name}: ${name} [^;]* backwards;`));
  });

  it("bar-pop leaves the bulk bar's centering to its translate class", () => {
    expect(keyframes("bar-pop")).not.toContain("-50%");
  });
});
