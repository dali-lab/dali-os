import { Presentation } from "lucide-react";
import { ReadOnlySlide } from "~/components/slides/collab/ReadOnlyDeck";
import { SlideStepper, SlideViewer } from "~/components/slides/SlideViewer";
import type { JourneyModule } from "~/journeys/lib/types";

/** A module's slides for learners: its own slides, or the copy of its Drive deck. */
export function ModuleSlides({
  module: mod,
  index,
  onIndexChange,
  finalAction,
}: {
  module: Pick<JourneyModule, "slides" | "deck">;
  index: number;
  onIndexChange: (index: number) => void;
  finalAction: { label: string; onClick: () => void };
}) {
  if (!mod.deck) return <SlideViewer slides={mod.slides ?? []} index={index} onIndexChange={onIndexChange} finalAction={finalAction} />;
  const copy = mod.deck.copy;
  if (!copy) {
    return (
      <div className="p-10 text-center">
        <Presentation className="mx-auto size-icon-xl text-os-muted" aria-hidden />
        <p className="mt-3 font-medium">These slides can't be shown</p>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
          The Drive deck was deleted, has no slides, or you can't open it.
        </p>
      </div>
    );
  }
  return (
    <SlideStepper
      slides={copy.slides}
      index={index}
      onIndexChange={onIndexChange}
      finalAction={finalAction}
      renderSlide={(slide) => <ReadOnlySlide slide={slide} themeId={copy.themeId} />}
    />
  );
}
