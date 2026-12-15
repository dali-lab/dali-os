import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { STALE_FORM_ERROR } from "~/forms/lib/form-errors";

describe("STALE_FORM_ERROR", () => {
  it("is plain wording with no em dash", () => {
    expect(STALE_FORM_ERROR).toBe(
      "This form changed while you were filling it in. Reload to see the latest version.",
    );
    expect(STALE_FORM_ERROR).not.toContain("—");
  });

  it("is the same text the public submit path returns", () => {
    const source = readFileSync(new URL("../public-form.ts", import.meta.url), "utf8");
    expect(source).toContain(STALE_FORM_ERROR);
  });
});
