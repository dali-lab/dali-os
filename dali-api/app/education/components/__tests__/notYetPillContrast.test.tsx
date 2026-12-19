import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ComplianceStatusPill } from "../../routes/education.compliance";

const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
const LIGHT_BLOCK = css.indexOf("html.light .os-shell,\n.light {");

function token(name: string, theme: "dark" | "light") {
  const m = css.slice(theme === "dark" ? 0 : LIGHT_BLOCK).match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`token ${name} not found for ${theme}`);
  return m[1];
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const over = (fg: string, pct: number, bg: string) =>
  rgb(fg).map((v, i) => v * (pct / 100) + rgb(bg)[i] * (1 - pct / 100));
const luminance = (c: number[]) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("Not yet pill", () => {
  const html = renderToStaticMarkup(<ComplianceStatusPill compliant={false} />);

  it("is a translucent red pill with no dot and no outline", () => {
    expect(html).toContain("Not yet");
    expect(html).toContain("bg-os-red/15");
    expect(html).toContain("text-[color-mix(in_srgb,var(--color-os-red)_65%,var(--color-os-fg))]");
    expect(html).not.toContain("h-2 w-2");
    expect(html).not.toContain("border");
  });

  it.each(["os-bg", "os-card"])("keeps text at 4.5:1 or better over %s in both themes", (surface) => {
    for (const theme of ["dark", "light"] as const) {
      const fill = over(token("os-red", theme), 15, token(surface, theme));
      const text = over(token("os-red", theme), 65, token("os-fg", theme));
      const ratio = contrast(text, fill);
      expect(ratio, `${surface} ${theme}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("stays inside a narrow cell and truncates rather than overflowing", () => {
    expect(html).toContain("max-w-full");
    expect(html).toContain("truncate");
  });
});
