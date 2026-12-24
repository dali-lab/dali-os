import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { PILL_TONES } from "../Pill";
import { MODAL_TITLE_CLASS } from "../../Modal";

const APP = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(join(APP, p), "utf8");
const css = read("app.css");

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `${selector} block`).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("\n}", start));
}

function sources(dir: string): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || name === "generated" || /\.test\.tsx?$/.test(name)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });
}

describe("shell token remaps", () => {
  const shell = block(".os-shell,\nhtml.os-shell");

  it("draws destructive in the os red, light and dark", () => {
    expect(shell).toContain("--color-destructive: var(--color-os-red);");
    expect(shell).toContain("--color-destructive-foreground: var(--color-os-bg);");
  });

  it("points the semantic ring at the focus token", () => {
    expect(shell).toContain("--color-ring: var(--color-os-focus);");
  });
});

describe("accent ink, on-accent label and focus ring", () => {
  const shellAccent = css.slice(css.indexOf("--color-os-accent: color-mix(in srgb, var(--mode-accent, #8fb6f2) 70%, white);"));

  it("derive from the active area inside the shell", () => {
    expect(shellAccent).toContain("--color-os-accent-ink: var(--os-accent-ink);");
    expect(shellAccent).toContain("--color-os-on-accent: color-mix(in srgb, var(--mode-accent-ink, #2f5fb5) 55%, black);");
  });

  it("fall back to the on-white ink outside the shell in light mode", () => {
    const light = block("html.light");
    expect(light).toContain("--color-os-accent-ink: #2f5fb5;");
  });

  it("keep focus the same blue in every section", () => {
    expect([...css.matchAll(/--color-os-focus:\s*([^;]+);/g)].map((m) => m[1])).toEqual(["#8fb6f2", "#2f5fb5"]);
  });

  it("labels the primary button with the on-accent token", () => {
    expect(block(".os-shell .dali-btn--primary")).toContain("color: var(--color-os-on-accent);");
  });

  it("leaves no other primary button class or label patch", () => {
    expect(css).not.toMatch(/\.os-btn-primary\b|\.os-btn-tint\b/);
    expect(css).not.toMatch(/\.bg-os-accent\.text-os-bg/);
    expect(css).not.toContain("70%, black)");
  });

  it("rings focused checks, radios and switches with the focus token", () => {
    expect(css).toMatch(/\.os-shell input:focus-visible \+ \.dali-switch \{\n  --tw-ring-color: var\(--color-os-focus\);/);
  });
});

describe("shell buttons", () => {
  it("draw focus in the focus color with a gap, not the pastel fill", () => {
    const rule = block(".os-shell .dali-btn:focus-visible");
    expect(rule).toContain("var(--color-os-focus)");
    expect(rule).not.toContain("var(--color-os-accent)");
  });

  it("label a pressed edit button with the on-accent token", () => {
    expect(block('.os-edit-btn[aria-pressed="true"]')).toContain("color: var(--color-os-on-accent);");
  });

  it("keep the danger label red while a ghost button is hovered", () => {
    expect(css.indexOf(".os-shell .dali-btn--ghost.dali-btn--danger {")).toBeGreaterThan(
      css.indexOf(".os-shell .dali-btn--ghost:hover {"),
    );
  });
});

describe("app sources", () => {
  const files = sources(".");

  it("build primary actions from Button, not the retired classes", () => {
    const offenders = files.filter((f) => /\bos-btn-primary\b|\bos-btn-tint\b|\bactionBtnPrimary\b/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it("only use os color and radius classes that have a token", () => {
    const tokens = new Set([...css.matchAll(/--(?:color|radius)-(os-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    const classes =
      /(?<![\w-])(?:bg|text|border(?:-[trblxyse])?|ring|fill|stroke|from|to|via|outline|divide|rounded(?:-[trbl]{1,2})?)-(os-[a-z0-9-]+)/g;
    const offenders = files.flatMap((f) =>
      [...read(f).matchAll(classes)].filter((m) => !tokens.has(m[1])).map((m) => `${f}: ${m[0]}`),
    );
    expect(offenders).toEqual([]);
  });

  it("mark a quiet danger button with tone, which the shell rules read", () => {
    const pattern = /buttonClasses\("(?:ghost|secondary)", "\w+", "text-destructive|<Button variant="(?:ghost|secondary)"[^>]*className="text-destructive/;
    expect(files.filter((f) => pattern.test(read(f)))).toEqual([]);
  });

  it("never draw focus with the accent fill", () => {
    const offenders = files.filter((f) => /focus(?:-visible|-within)?:ring-os-accent/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it("label a solid accent fill only with the on-accent token", () => {
    const pattern = /\bbg-os-accent\s[^"'`]*\btext-(?:os-bg|os-card|white|navy-deep)\b/;
    const offenders = files.filter((f) => pattern.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it("Pill danger uses one red for chip and dot", () => {
    expect(PILL_TONES.danger).toBe("bg-os-red/15 text-os-red");
  });

  it("dialog titles ask for the weight the title face loads", () => {
    expect(MODAL_TITLE_CLASS).toContain("font-semibold");
    expect(MODAL_TITLE_CLASS).not.toContain("font-medium");
  });
});

describe("chrome layers and sizes", () => {
  it.each(["components/LayoutOS.tsx", "components/LayoutPortalOS.tsx"])(
    "%s stacks through Z, not literal z classes",
    (file) => {
      expect(read(file)).not.toMatch(/(?<![\w-])z-(?:\d+|\[\d+\])(?![\w-])/);
    },
  );

  it("pins the chrome heights in px", () => {
    expect(css).toContain("--spacing-os-topbar: 56px;");
    expect(css).toContain("--spacing-os-pagebar: 44px;");
    expect(css).toContain("--spacing-os-pagebar-btn: 32px;");
    expect(css).toContain("--spacing-os-touch: 44px;");
    expect(block("  .os-input--lg:not(.os-input--bare)")).toContain("height: var(--spacing-os-touch);");
  });

  it("puts the mobile drawer's rail on the rail's own scale", () => {
    expect(read("components/LayoutOS.tsx")).toContain('<div className="os-rail-scale h-full">{renderRail(false)}</div>');
  });
});

describe("org avatars", () => {
  it("are rounded squares, never circles", () => {
    const code = read("partners/components/org/OrgAvatar.tsx");
    expect(code).toContain("rounded-lg");
    expect(code).toContain("rounded-os-card");
    expect(code).not.toContain("rounded-full");
  });
});
