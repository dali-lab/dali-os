import type { CSSProperties } from "react";
import { HtmlPreviewContext } from "~/components/slides/deck/html-preview";
import { SlideRender } from "~/components/slides/deck/SlideRender";
import type { RenderSlide } from "~/components/slides/deck/snapshot";
import { themeById, themeVars } from "~/components/slides/deck/themes";

/** The whole slide, with its own background color filling whatever the card has left over. */
export default function FirstSlide({ pageId, themeId, slide }: { pageId: string; themeId: string; slide: RenderSlide }) {
  const theme = themeById(themeId);
  const ground = slide.background?.kind === "color" ? slide.background.token : "ground";
  return (
    <div
      data-testid="card-preview"
      aria-hidden
      inert
      className="grid h-full place-items-center overflow-hidden"
      style={{ ...(themeVars(theme) as CSSProperties), background: `var(--slide-${ground})`, containerType: "size" }}
    >
      <div style={{ width: "min(100cqw, calc(100cqh * 16 / 9))" }}>
        <HtmlPreviewContext.Provider value={{ pageId }}>
          <SlideRender slide={slide} theme={theme} />
        </HtmlPreviewContext.Provider>
      </div>
    </div>
  );
}
