import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "landing", "landing.css"), "utf8");

it("bounds the avatar's grid tracks so a portrait photo stays inside the circle", () => {
  const rule = css.match(/\.landing-birthday-avatar \{([^}]*)\}/)?.[1];
  expect(rule).toContain("grid-template: minmax(0, 1fr) / minmax(0, 1fr);");
});
