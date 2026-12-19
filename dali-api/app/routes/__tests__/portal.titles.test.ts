import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const routesDir = join(__dirname, "..");
const portalRoutes = readdirSync(routesDir).filter((f) => /^portal\..*\.tsx$/.test(f));

describe("portal page titles", () => {
  it.each(portalRoutes)("%s ends its title with \"· DALI OS\"", (file) => {
    const src = readFileSync(join(routesDir, file), "utf8");
    const meta = src.match(/export const meta[\s\S]*?\];/)?.[0] ?? "";
    for (const [, , title] of meta.matchAll(/\btitle:\s*(["`])([\s\S]*?)\1\s*\}/g)) {
      expect(title).toMatch(/· DALI OS$/);
    }
  });
});
