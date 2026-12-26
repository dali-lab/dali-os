import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { ScaledSlide } from "~/components/slides/deck/SlideRender";
import type { RenderSlide } from "~/components/slides/deck/snapshot";
import { cn } from "~/lib/cn";
import { CommentableStage, FitBox, type StageComments } from "./SlideStage";
import { HtmlFrame } from "~/components/slides/deck/content-render";
import { themeById } from "~/components/slides/deck/themes";
import { SlideRender } from "~/components/slides/deck/SlideRender";

/** One deck slide as viewers see it, embedded pages included. */
export function ReadOnlySlide({ slide, themeId, className }: { slide: RenderSlide; themeId: string; className?: string }) {
  return (
    <SlideRender
      className={className}
      slide={slide}
      theme={themeId}
      renderFree={({ element, placed, fallback }) => (element.kind === "html" ? <HtmlFrame element={element} placed={placed} theme={themeById(themeId)} /> : fallback)}
    />
  );
}

/** A deck drawn from loader data: the view for people who can't edit, and for decks this build doesn't know how to edit. */
export function ReadOnlyDeck({
  slides,
  themeId,
  notice,
  currentId,
  onSelect,
  comments,
}: {
  slides: RenderSlide[];
  themeId: string;
  notice?: string;
  /** Lets the page choose the slide, as when a comment link names one. */
  currentId?: string | null;
  onSelect?: (id: string) => void;
  comments?: StageComments;
}) {
  const [localIndex, setLocalIndex] = useState(0);
  const controlled = slides.findIndex((s) => s.id === currentId);
  const index = controlled >= 0 ? controlled : localIndex;
  const setIndex = (i: number) => (setLocalIndex(i), slides[i] && onSelect?.(slides[i].id));
  const current = slides[Math.min(index, slides.length - 1)];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {notice && (
        <p role="status" className="shrink-0 border-b border-border px-4 py-2 text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {!current ? (
        <p className="p-6 text-muted-foreground">This deck doesn't have any slides yet.</p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Slides" className="hidden w-44 shrink-0 overflow-y-auto md:block border-r border-border p-2">
            <ol className="flex flex-col gap-2">
              {slides.map((slide, i) => (
                <li key={slide.id} className="flex items-start gap-1.5">
                  <span className="w-4 pt-1 text-right text-xs tabular-nums text-os-muted">{i + 1}</span>
                  <button
                    type="button"
                    onClick={() => setIndex(i)}
                    aria-current={slide.id === current.id ? "true" : undefined}
                    aria-label={`Slide ${i + 1}`}
                    className={cn(
                      "block min-w-0 flex-1 overflow-hidden rounded-lg ring-2 transition-shadow",
                      slide.id === current.id ? "ring-os-accent-ink" : "ring-border hover:ring-muted-foreground/40",
                    )}
                  >
                    <ScaledSlide slide={slide} theme={themeId} className="pointer-events-none" />
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <div className="flex min-w-0 flex-1 flex-col p-2 md:p-4">
            <FitBox>
              {() => (
                <CommentableStage slide={current} comments={comments}>
                  <ReadOnlySlide className="rounded-os-card shadow-sm ring-1 ring-border" slide={current} themeId={themeId} />
                </CommentableStage>
              )}
            </FitBox>
            <div className="flex shrink-0 items-center justify-center gap-3 pt-2 md:hidden">
              <IconButton label="Previous slide" icon={ChevronLeft} disabled={index <= 0} onClick={() => setIndex(index - 1)} className="touch:min-h-10 touch:min-w-10" />
              <span className="text-sm tabular-nums text-muted-foreground">
                {index + 1} of {slides.length}
              </span>
              <IconButton label="Next slide" icon={ChevronRight} disabled={index >= slides.length - 1} onClick={() => setIndex(index + 1)} className="touch:min-h-10 touch:min-w-10" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
