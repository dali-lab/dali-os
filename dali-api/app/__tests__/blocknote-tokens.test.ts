import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const read = (file: string) => readFileSync(path.resolve(__dirname, "../..", file), "utf8");
const css = read("app/app.css");
const names = [...new Set(read("node_modules/@blocknote/shadcn/dist/blocknote-shadcn.js").match(/\btext-[a-z-]+-foreground\b/g))].map((c) => c.slice(5));

const block = (selector: string) => {
  const start = css.indexOf(`\n${selector}`);
  return css.slice(start, css.indexOf("\n}", start));
};

it("finds the text colors the document editor's own parts use", () => {
  expect(names).toEqual(expect.arrayContaining(["primary-foreground", "secondary-foreground", "card-foreground"]));
});

it.each(["@theme {", "html.dark,", ".os-shell,"])("%s block defines each of them", (selector) => {
  const defined = block(selector);
  expect(names.filter((name) => !defined.includes(`--color-${name}:`))).toEqual([]);
});
