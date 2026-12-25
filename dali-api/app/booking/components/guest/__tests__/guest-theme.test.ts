import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..", "..", "..", "..");
const guestDir = join(root, "app/booking/components/guest");
const routesDir = join(root, "app/booking/routes");
const sources = [
  ...readdirSync(guestDir).filter((f) => f.endsWith(".tsx")).map((f) => join(guestDir, f)),
  ...readdirSync(routesDir).filter((f) => /^book\..*\.tsx$/.test(f)).map((f) => join(routesDir, f)),
].map((path) => ({ path, src: readFileSync(path, "utf8") }));

const css = readFileSync(join(root, "app/app.css"), "utf8");

function block(selector: string) {
  const start = css.indexOf(`${selector} {`);
  return start === -1 ? "" : css.slice(start, css.indexOf("}", start));
}

describe("guest booking pages follow the color scheme", () => {
  it("never pin the light scheme on the page wrapper", () => {
    for (const { path, src } of sources) expect(src, path).not.toMatch(/guest-page light\b/);
  });

  it("avoid bg-white, which html.dark repaints with !important", () => {
    for (const { path, src } of sources) expect(src, path).not.toMatch(/\bbg-white(?![/\w-])/);
  });

  it("wear dali.os, with no colors or fonts of their own on the right side", () => {
    for (const { path, src } of sources) {
      expect(src, path).not.toMatch(/(?:text|bg|border)-guest-|font-heading/);
      if (/"[^"]*guest-page[^"/]*"/.test(src) && !/guest-page\.server/.test(src)) expect(src, path).toMatch(/os-shell guest-page/);
    }
    expect(css).not.toMatch(/--color-guest-/);
  });

  it("mark an open day in a tint and a picked one with a 2px edge, in light and dark", () => {
    expect(block(".guest-day")).toContain("var(--mode-accent, #8fb6f2)");
    expect(block("html.dark .guest-day")).toContain("var(--color-os-accent)");
    expect(css).toMatch(/\.guest-day--picked,\s*\.guest-slot--picked \{\s*box-shadow: inset 0 0 0 2px var\(--color-os-accent-ink\)/);
  });
});
