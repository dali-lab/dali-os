import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ART_TOKENS } from "../art-tokens";

it("matches every cover art color in app.css", () => {
  const css = readFileSync("app/app.css", "utf8");
  const firstValue = (name: string) => new RegExp(`^\\s*${name}:\\s*([^;]+);`, "m").exec(css)?.[1];
  for (const [name, value] of Object.entries(ART_TOKENS)) expect([name, value]).toEqual([name, firstValue(name)]);
  for (const [, name] of css.matchAll(/^\s*(--art-[\w-]+):/gm)) expect(ART_TOKENS).toHaveProperty(name!);
});
