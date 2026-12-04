import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "~": path.resolve(__dirname, "./app") } },
  test: { include: ["scripts/generate-docs-reference.ts"], environment: "node" },
});
