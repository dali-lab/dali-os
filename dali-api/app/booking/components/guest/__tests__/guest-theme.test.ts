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

  it("give every guest token a dark value", () => {
    const light = [...css.matchAll(/^\s*(--color-guest-[\w-]+):/gm)].map((m) => m[1]);
    const dark = block("html.dark .guest-page");
    expect(light.length).toBeGreaterThan(0);
    for (const token of new Set(light)) expect(dark, token).toContain(`${token}:`);
    expect(dark).toContain("color-scheme: dark");
  });
});
