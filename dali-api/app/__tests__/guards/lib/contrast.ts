import { readFileSync } from "node:fs";
import { join } from "node:path";
import { APP_ROOT } from "./source";

export const APP_CSS = readFileSync(join(APP_ROOT, "app.css"), "utf8");

export type Rgb = [number, number, number];
export type Mode = "light" | "dark";

export function rgb(hex: string): Rgb {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

/** `share` of `top` over `under`, the way color-mix with transparent paints. */
export function over(top: Rgb, share: number, under: Rgb): Rgb {
  return top.map((v, i) => v * share + under[i] * (1 - share)) as Rgb;
}

function luminance(color: Rgb) {
  const [r, g, b] = color.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Rgb, b: Rgb) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** A hex token's value from app.css: the `@theme` default is dark, the `html.light` block is light. */
export function token(name: string, mode: Mode): Rgb {
  const block =
    mode === "dark"
      ? APP_CSS.slice(APP_CSS.indexOf("@theme {"), APP_CSS.indexOf("html.dark,"))
      : APP_CSS.slice(APP_CSS.indexOf("html.light .os-shell,\n.light {"));
  const value = block.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  if (!value) throw new Error(`--color-${name} has no ${mode} hex in app.css`);
  return rgb(value);
}
