import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { APP_CSS, contrast, over, token, type Mode } from "~/__tests__/guards/lib/contrast";
import { JourneyGround } from "~/journeys/components/JourneyGround";

it("puts a glow behind the page that nobody has to click or hear about", () => {
  const html = renderToStaticMarkup(<JourneyGround className="flex">Lesson</JourneyGround>);
  expect(html).toMatch(/^<div class="os-journey-ground flex"><div aria-hidden="true" class="os-journey-glow"><\/div>Lesson/);
  expect(APP_CSS).toMatch(/\.os-journey-glow \{[^}]*pointer-events: none/);
});

it("keeps text on it readable at the heart of each glow", () => {
  const css = APP_CSS.slice(APP_CSS.indexOf(".os-journey-ground {"));
  const quiet = Number(css.match(/--color-os-muted: color-mix\(in srgb, var\(--color-os-fg\) (\d+)%/)![1]) / 100;
  const glows = [...css.matchAll(/--glow(?:-2)?: color-mix\(in srgb, var\(--color-(os-dot-\w+)\) (\d+)%/g)];
  expect(glows).toHaveLength(2);
  for (const [, name, share] of glows) {
    for (const mode of ["light", "dark"] as Mode[]) {
      const ground = over(token(name!, mode), Number(share) / 100, token("os-bg", mode));
      const words = token("os-fg", mode);
      expect(contrast(words, ground), `${name} ${mode}`).toBeGreaterThanOrEqual(7);
      expect(contrast(token("os-grey", mode), ground), `${name} ${mode} grey`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(over(words, quiet, ground), ground), `${name} ${mode} quiet`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

it("keeps the two glows apart at any width, so they never stack up behind the words", () => {
  const sizes = [...APP_CSS.matchAll(/radial-gradient\((\d+)% \d+rem at (\d+)%[^)]*var\(--glow/g)].map((m) => [Number(m[1]), Number(m[2])]);
  expect(sizes).toHaveLength(2);
  const reach = (at: number) => sizes.reduce((sum, [size, center]) => sum + Math.max(0, 1 - Math.abs(at - center!) / (size! * 0.7)), 0);
  for (let at = 0; at <= 100; at += 5) expect(reach(at)).toBeLessThanOrEqual(1);
});
