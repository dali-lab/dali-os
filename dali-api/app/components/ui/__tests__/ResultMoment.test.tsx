import { Check, X } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { APP_CSS, contrast, over, rgb, token, type Mode } from "~/__tests__/guards/lib/contrast";
import { ResultMoment } from "~/components/ui/ResultMoment";

describe("ResultMoment", () => {
  it("is a mark, a display heading and one line", () => {
    const html = renderToStaticMarkup(
      <ResultMoment icon={Check} titleId="t" title="Module complete">
        You finished Sketching.
      </ResultMoment>,
    );
    expect(html).toMatch(/data-slot="mark"[^>]*><svg/);
    expect(html).toMatch(/<h2 id="t" class="os-display os-display--moment"[^>]*>Module complete<\/h2>/);
    expect(html).toContain("You finished Sketching.");
  });

  it("shows a face in place of the mark, and says a bad result in words as well as color", () => {
    const html = renderToStaticMarkup(<ResultMoment icon={Check} photoUrl="/ada.jpg" title="Ada Lovelace" />);
    expect(html).toContain('src="/ada.jpg"');
    expect(html).not.toContain("<svg");
    const bad = renderToStaticMarkup(<ResultMoment fill tone="danger" icon={X} title="Not checked in" />);
    expect(bad).toContain("os-moment--danger");
    expect(bad).toContain("Not checked in");
  });

  it("is readable on its fills and shows its mark in light and dark", () => {
    for (const [tone, name] of [["good", "os-green"], ["danger", "os-danger"]]) {
      const fill = rgb(APP_CSS.match(new RegExp(`--moment-${tone}-fill: (#[0-9a-f]{6})`))![1]!);
      expect(contrast([255, 255, 255], fill), tone).toBeGreaterThanOrEqual(4.5);
      for (const mode of ["light", "dark"] as Mode[]) {
        const color = token(name!, mode);
        expect(contrast(color, over(color, 0.16, token("os-card", mode))), `${tone} ${mode}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
