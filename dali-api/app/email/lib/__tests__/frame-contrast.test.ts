import { describe, expect, it } from "vitest";
import { MEMBER_COLORS as C, renderMemberFrame } from "~/email/lib/member-frame";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const html = renderMemberFrame({ contentHtml: "", baseUrl: "https://example.com" });
const dark = (cls: string, prop: string) =>
  html.match(new RegExp(`\\[data-ogsc\\] \\.${cls}(?:, [^{]*)? \\{ ${prop}:(#[0-9a-f]{6})`))![1];

describe("email text", () => {
  it.each(["fg", "grey", "muted", "accent"] as const)("%s reads on the card and the footer in light", (ink) => {
    for (const ground of [C.card, C.tint]) expect(contrast(C[ink], ground)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["mf-fg", "mf-grey", "mf-muted", "mf-accent"])("%s reads on the card and the footer in dark", (cls) => {
    for (const ground of [dark("mf-card", "background"), dark("mf-tint", "background")])
      expect(contrast(dark(cls, "color"), ground)).toBeGreaterThanOrEqual(4.5);
  });

  it("every blue link outside the body text turns light in dark", () => {
    for (const [tag] of html.matchAll(/<a [^>]*>/g)) if (tag.includes(`color:${C.accent}`)) expect(tag).toContain("mf-accent");
  });

  it("keeps the solid blue button", () => {
    expect(contrast(C.buttonText, C.accent)).toBeGreaterThanOrEqual(4.5);
  });
});
