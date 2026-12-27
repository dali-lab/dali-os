import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "theme.css"), "utf8");
const bodyOf = (selector: string) => {
  const start = css.indexOf(selector);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(css.indexOf("{", start), css.indexOf("}", start));
};

it("draws no selection ring in a document that can only be read", () => {
  expect(bodyOf('.dali-doc .bn-editor[contenteditable="false"] .bn-block-content.ProseMirror-selectednode > *')).toMatch(/outline:\s*none/);
});

it("keeps a link card inside its page and out of the browser's link colors", () => {
  expect(bodyOf(".dali-doc .bn-visual-media-wrapper:has(> .dali-embed)")).toMatch(/max-width:\s*100%/);
  expect(bodyOf(".dali-doc a.dali-embed")).toMatch(/color:\s*inherit/);
});
