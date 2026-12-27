import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "theme.css"), "utf8");
const bodyOf = (selector: string) => {
  const start = css.lastIndexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  return css.slice(css.indexOf("{", start), css.indexOf("}", start));
};

it("stops a heading below the page header when Contents jumps to it", () => {
  expect(bodyOf('.dali-doc [data-content-type="heading"]')).toMatch(/scroll-margin-top:\s*calc\(var\(--doc-clear-top, 0px\) \+ 1rem\)/);
});

it("keeps the find bar in view under the page header", () => {
  const dock = bodyOf(".dali-find-dock");
  expect(dock).toMatch(/position:\s*sticky/);
  expect(dock).toMatch(/top:\s*var\(--doc-clear-top, 0px\)/);
  expect(dock).toMatch(/height:\s*0/);
});

it("clears the phone's top bar too, except in the side panel that covers it", () => {
  expect(css).toMatch(/\n\.doc-surface \{[^}]*--doc-clear-top:\s*var\(--doc-bar-h, 0px\)/);
  expect(bodyOf(".pt-os-topbar .doc-surface:not(.doc-surface--panel)")).toMatch(/--doc-bar-h, 0px\) \+ var\(--spacing-os-topbar\)/);
});
