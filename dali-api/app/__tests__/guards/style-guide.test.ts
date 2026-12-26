import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastRatio, readColor, withStyleTables } from "../../../scripts/lib/style-tables";
import { APP_CSS } from "./lib/contrast";

const guide = readFileSync(resolve(__dirname, "../../../../STYLE_GUIDE.md"), "utf8");

describe("STYLE_GUIDE.md", () => {
  it("has the tables app.css gives (run npm run docs:style)", () => {
    expect(withStyleTables(guide, APP_CSS)).toBe(guide);
  });

  it.each(["ems-extension/content.js", "ems-extension/popup.html", "jobx-extension/popup.html"])("%s has no retired token value", (file) => {
    expect(readFileSync(resolve(__dirname, "../../../..", file), "utf8")).not.toMatch(/#78899a|#eaeff5/i);
  });

  it("stays short", () => {
    expect(guide.split("\n").length).toBeLessThanOrEqual(500);
  });

  it.each(["os-fg", "os-grey", "os-muted"])("%s reads on every surface", (text) => {
    for (const mode of ["light", "dark"] as const)
      for (const ground of ["os-bg", "os-nav", "os-card", "os-raised", "os-well"])
        expect(
          contrastRatio(readColor(APP_CSS, text, mode), readColor(APP_CSS, ground, mode)),
          `${ground} in ${mode}`,
        ).toBeGreaterThanOrEqual(4.5);
  });
});
