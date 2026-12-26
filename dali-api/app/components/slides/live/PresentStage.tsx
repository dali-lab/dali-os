import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import { useDesktopVersion } from "~/lib/desktop";
import { Button } from "~/components/ui/Button";
import { movePosition, samePosition, type DeckPosition } from "~/components/slides/deck/builds";
import { PauseCustomCodeButton } from "./PauseCustomCodeButton";
import { navActionFor, nextIndex } from "./keys";
import type { RenderSlide } from "./types";
import type { RenderSlide as DeckSlide } from "~/components/slides/deck/snapshot";
import { SlideTransitionStage } from "./SlideTransitionStage";
import { useEnterStep } from "./useBuildMotion";

export interface PresentStageProps {
  slideIds: string[];
  index: number;
  onIndexChange: (index: number) => void;
  /** With `onPositionChange`, navigation moves through build steps as well as slides. */
  step?: number;
  stepsOf?: (index: number) => number;
  isAuto?: (index: number, step: number) => boolean;
  onPositionChange?: (pos: DeckPosition) => void;
  renderSlide: RenderSlide;
  transitions?: { slides: DeckSlide[]; themeId: string };
  onExit?: () => void;
  navigable?: boolean;
  hasCustomCode?: boolean;
  touchControls?: boolean;
  children?: React.ReactNode;
}

const ASPECT = 16 / 9;

export function PresentStage({ slideIds, index, onIndexChange, step, stepsOf, isAuto, onPositionChange, renderSlide, transitions, onExit, navigable = true, hasCustomCode = false, touchControls = false, children }: PresentStageProps) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const desktop = useDesktopVersion() != null;
  const total = slideIds.length;
  const slideId = slideIds[index];
  const enterStep = useEnterStep(index, step ?? 0);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setWidth(Math.floor(Math.min(el.clientWidth, el.clientHeight * ASPECT)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const go = useCallback(
    (action: NonNullable<ReturnType<typeof navActionFor>>) => {
      if (action === "exit") return onExit?.();
      if (!navigable) return;
      if (onPositionChange) {
        const from = { index, step: step ?? 0 };
        const to = movePosition(action, from, total, stepsOf ?? (() => 0), isAuto);
        if (!samePosition(from, to)) onPositionChange(to);
        return;
      }
      const next = nextIndex(action, index, total);
      if (next !== index) onIndexChange(next);
    },
    [index, step, stepsOf, isAuto, total, navigable, onIndexChange, onPositionChange, onExit],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const action = navActionFor(e.key);
      if (!action) return;
      e.preventDefault();
      go(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const fullscreen = () => {
    void root.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div ref={root} className="relative flex h-full w-full items-center justify-center bg-background" data-testid="present-stage">
      <div
        className="cursor-pointer"
        style={{ width, aspectRatio: "16 / 9" }}
        onClick={() => go("next")}
        data-testid="present-slide"
      >
        {slideId && width > 0 ? (
          transitions ? (
            <SlideTransitionStage slides={transitions.slides} themeId={transitions.themeId} slideId={slideId} step={step} enterStep={enterStep} width={width} renderSlide={renderSlide} />
          ) : (
            renderSlide(slideId, { width, step, enterStep })
          )
        ) : null}
      </div>
      <div className="absolute right-3 top-3 flex items-center gap-2">
        {hasCustomCode && <PauseCustomCodeButton />}
        {desktop ? (
          <span className="rounded-os-item bg-card px-2.5 py-1 text-xs text-muted-foreground">Press ⌃⌘F for full screen</span>
        ) : (
          typeof document !== "undefined" &&
          document.fullscreenEnabled && (
            <Button variant="ghost" size="sm" onClick={fullscreen} aria-label="Full screen">
              <Maximize2 className="size-icon-sm" aria-hidden />
              Full screen
            </Button>
          )
        )}
      </div>
      {touchControls && (
        <div data-testid="present-touch-controls" className="absolute left-3 top-3 z-10 hidden items-center gap-1 rounded-os-item bg-popover p-1 shadow-lg touch:flex">
          {navigable && <IconButton label="Previous slide" icon={ChevronLeft} onClick={() => go("prev")} className="min-h-10 min-w-10" />}
          {navigable && <IconButton label="Next slide" icon={ChevronRight} onClick={() => go("next")} className="min-h-10 min-w-10" />}
          {onExit && <IconButton label="End presentation" icon={X} onClick={() => go("exit")} className="min-h-10 min-w-10" />}
        </div>
      )}
      {children}
    </div>
  );
}
