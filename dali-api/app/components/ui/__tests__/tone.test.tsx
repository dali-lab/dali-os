import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { APP_CSS, contrast, over, token, type Mode } from "~/__tests__/guards/lib/contrast";
import { BoardCard } from "~/components/board/BoardCard";
import { Card } from "~/components/ui/Card";
import { Pill } from "~/components/ui/Pill";
import { ToggleChip } from "~/components/ui/ToggleChip";
import { toneClass, type Tone } from "~/components/ui/tone";

const TONES: Record<Tone, string> = { good: "os-green", warning: "os-amber", danger: "os-danger" };

describe("a tone", () => {
  it("colors a Pill, a Card and a picked ToggleChip, and nothing that didn't ask", () => {
    for (const tone of Object.keys(TONES) as Tone[]) {
      expect(renderToStaticMarkup(<Pill tone={tone}>No hire</Pill>)).toContain(toneClass(tone));
      expect(renderToStaticMarkup(<Card tone={tone}>Private</Card>)).toContain(toneClass(tone));
      expect(renderToStaticMarkup(<ToggleChip on tone={tone} onToggle={() => {}}>Concerning</ToggleChip>)).toContain(toneClass(tone));
      expect(renderToStaticMarkup(<ToggleChip on={false} tone={tone} onToggle={() => {}}>Concerning</ToggleChip>)).not.toContain("os-tone");
    }
    expect(renderToStaticMarkup(<Pill>Design</Pill>)).toContain("bg-os-tag");
    expect(renderToStaticMarkup(<Card>Plain</Card>)).toContain("bg-card");
  });

  it("keeps words, hints and icons readable on its wash, on a page and on a card", () => {
    const share = Number(APP_CSS.match(/var\(--tone\) (\d+)%/)![1]) / 100;
    for (const [tone, name] of Object.entries(TONES)) {
      expect(APP_CSS).toMatch(new RegExp(`os-tone--${tone} \\{\\s*--tone: var\\(--color-${name}\\)`));
      for (const mode of ["light", "dark"] as Mode[]) {
        for (const under of ["os-card", "os-bg"]) {
          const ground = over(token(name, mode), share, token(under, mode));
          const at = `${tone} ${mode} ${under}`;
          expect(contrast(token("os-fg", mode), ground), at).toBeGreaterThanOrEqual(7);
          expect(contrast(token(name, mode), ground), `${at} icon`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
});

describe("a card that needs a look", () => {
  const card = (props: { attention?: boolean; selected?: boolean }) =>
    renderToStaticMarkup(<BoardCard isDragging={false} onOpen={() => {}} {...props}>Task</BoardCard>);

  it("is outlined, unless it is picked", () => {
    expect(card({ attention: true })).toContain("os-needs-look");
    expect(card({ attention: true, selected: true })).not.toContain("os-needs-look");
    expect(card({})).not.toContain("os-needs-look");
  });

  it("has an outline that shows in light and dark", () => {
    const share = Number(APP_CSS.match(/os-needs-look \{[^}]*var\(--color-os-amber\) (\d+)%/)![1]) / 100;
    for (const mode of ["light", "dark"] as Mode[]) {
      const ground = token("os-card", mode);
      expect(contrast(over(token("os-amber", mode), share, ground), ground), mode).toBeGreaterThanOrEqual(3);
    }
  });
});
