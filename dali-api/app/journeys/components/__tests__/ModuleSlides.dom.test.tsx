// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/slides/collab/ReadOnlyDeck", () => ({
  ReadOnlySlide: ({ slide, themeId }: { slide: { id: string }; themeId: string }) => (
    <div data-testid="deck-slide" data-theme={themeId}>
      {slide.id}
    </div>
  ),
}));
vi.mock("~/components/slides/SlideCanvas", () => ({
  SlideCanvas: ({ slide }: { slide: { id: string } }) => <div data-testid="own-slide">{slide.id}</div>,
}));

import { ModuleSlides } from "../ModuleSlides";
import { createSlide } from "~/journeys/lib/journey-edit";

let container: HTMLDivElement;
let root: Root;
const finalAction = { label: "Take the quiz", onClick: vi.fn() };
const deckSlide = (id: string) => ({ id, pos: 0, layoutId: "title", elements: [] });

async function mount(module: Parameters<typeof ModuleSlides>[0]["module"], index = 0) {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<ModuleSlides module={module} index={index} onIndexChange={() => {}} finalAction={finalAction} />));
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ModuleSlides", () => {
  it("plays the copy of a Drive deck in its theme, with the module's next step at the end", async () => {
    await mount({ deck: { pageId: "p", title: "Deck", copy: { themeId: "dali-light", slides: [deckSlide("s1"), deckSlide("s2")] } } }, 1);
    const shown = container.querySelector<HTMLElement>('[data-testid="deck-slide"]')!;
    expect(shown.textContent).toBe("s2");
    expect(shown.dataset.theme).toBe("dali-light");
    expect(container.textContent).toContain("2 of 2");
    expect(container.textContent).toContain("Take the quiz");
  });

  it("says the slides can't be shown when a deck has no copy", async () => {
    await mount({ deck: { pageId: "p", title: "Deck" } });
    expect(container.textContent).toContain("These slides can't be shown");
    expect(container.querySelector('[data-testid="deck-slide"]')).toBeNull();
  });

  it("plays the module's own slides when no deck is linked", async () => {
    const slides = [createSlide("title", "Hi")];
    await mount({ slides });
    expect(container.querySelector('[data-testid="own-slide"]')!.textContent).toBe(slides[0].id);
  });
});
