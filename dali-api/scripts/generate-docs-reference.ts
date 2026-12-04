import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { it } from "vitest";
import { renderEventsReference, renderToolsReference } from "./lib/docs-reference";

// Runs under vitest (npm run docs:reference) because the registry chain uses import.meta.glob, which plain tsx cannot load.
it("writes app/docs/pages/reference", () => {
  const dir = path.resolve(__dirname, "../app/docs/pages/reference");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "tools.md"), renderToolsReference());
  writeFileSync(path.join(dir, "events.md"), renderEventsReference());
});
