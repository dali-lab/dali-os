import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const FILES = [
  "components/LaunchWelcome.tsx",
  "components/sharing/ShareDialog.tsx",
  "signing/routes/sign.$bindingId.tsx",
  "activities/mechanics/scavenger-hunt.tsx",
];

it.each(FILES)("%s has no em dash in what people read", (file) => {
  const code = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|\s\/\/ .*$/gm, "");
  expect(code.split("\n").filter((line) => line.includes("—"))).toEqual([]);
});
