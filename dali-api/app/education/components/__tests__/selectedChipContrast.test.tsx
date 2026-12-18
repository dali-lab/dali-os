import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AREA_TONES } from "~/lib/nav-areas";
import { RosterMatrix } from "../RosterMatrix";

const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
const LIGHT_BLOCK = css.indexOf("html.light .os-shell,\n.light {");

function token(name: string, theme: "dark" | "light") {
  const from = theme === "dark" ? 0 : LIGHT_BLOCK;
  const m = css.slice(from).match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`token ${name} not found for ${theme}`);
  return m[1];
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, pct: number, b: string) => {
  const [x, y] = [rgb(a), rgb(b)];
  return x.map((v, i) => v * (pct / 100) + y[i] * (1 - pct / 100));
};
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

const { tint, ink } = AREA_TONES.education;
const accentFill = mix(tint, 70, "#ffffff");
const onAccent = mix(ink, 55, "#000000");

const FOREGROUND: Record<string, (theme: "dark" | "light") => number[]> = {
  "text-os-on-accent": () => onAccent,
  "text-os-card": (t) => rgb(token("os-card", t)),
  "text-os-bg": (t) => rgb(token("os-bg", t)),
};

function selectedToggleClass() {
  const html = renderToStaticMarkup(
    createElement(RosterMatrix, {
      sessions: [{ id: "s1", sequence: 1, datetime: "2026-11-18T22:00:00Z" }],
      students: [{ applicationId: "a1", name: "Ada", marks: {}, attended: 0 }],
      activeSessionId: "s1",
      onSelectSession: () => {},
      formatSessionDate: () => "Nov 18",
    }),
  );
  const m = html.match(/<button[^>]*aria-pressed="true"[^>]*class="([^"]*)"/) ?? html.match(/<button[^>]*class="([^"]*)"[^>]*aria-pressed="true"/);
  if (!m) throw new Error("no selected toggle rendered");
  return m[1];
}

describe("selected chip on the education accent", () => {
  it("prints readable text on the accent fill in both themes (>= 4.5:1)", () => {
    const cls = selectedToggleClass();
    const fg = Object.keys(FOREGROUND).find((k) => cls.split(/\s+/).includes(k));
    expect(fg, `selected toggle classes: ${cls}`).toBeDefined();
    for (const theme of ["dark", "light"] as const) {
      const ratio = contrast(FOREGROUND[fg!](theme), accentFill);
      expect(ratio, `${fg} on bg-os-accent in ${theme}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the accent label token itself clears 4.5:1 (the fix is reachable)", () => {
    expect(contrast(onAccent, accentFill)).toBeGreaterThanOrEqual(4.5);
  });

  it("uses the app's selected pair, bg-os-accent with text-os-on-accent", () => {
    expect(selectedToggleClass().split(/\s+/)).toEqual(expect.arrayContaining(["bg-os-accent", "text-os-on-accent"]));
  });

  it("no education chip fills with bg-os-accent and prints a theme surface on it", () => {
    const files: string[] = [];
    const walk = (d: string) =>
      readdirSync(d).forEach((f) => {
        const p = join(d, f);
        if (statSync(p).isDirectory()) return f === "__tests__" ? undefined : walk(p);
        if (p.endsWith(".tsx") && !p.includes(".test.")) files.push(p);
      });
    walk(join(process.cwd(), "app/education"));
    const bad: string[] = [];
    for (const p of files) {
      readFileSync(p, "utf8").split("\n").forEach((line, i) => {
        if (/(^|[\s"'`])bg-os-accent([\s"'`]|$)/.test(line) && /(^|[\s"'`])text-(os-bg|os-card|white)([\s"'`]|$)/.test(line)) {
          bad.push(`${p.replace(process.cwd() + "/", "")}:${i + 1}`);
        }
      });
    }
    expect(bad).toEqual([]);
  });
});
