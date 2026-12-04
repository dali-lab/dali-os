import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { it } from "vitest";
import { renderEventsReference, renderToolsReference } from "./lib/docs-reference";

// Runs under vitest (npm run docs:reference) because the registry chain uses import.meta.glob, which plain tsx cannot load.
it("writes docs/reference", () => {
  const dir = path.resolve(__dirname, "../../docs/reference");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "tools.mdx"), renderToolsReference());
  writeFileSync(path.join(dir, "events.mdx"), renderEventsReference());
});
