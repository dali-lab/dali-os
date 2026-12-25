import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { movePosition, samePosition, type DeckPosition, type NavMove } from "~/components/slides/deck/builds";
import { navActionFor, nextIndex } from "./keys";
import type { RenderSlide } from "./types";
import { useEnterStep } from "./useBuildMotion";

export interface PresenterViewProps {
  title: string;
  slideIds: string[];
  notes: Record<string, string>;
  index: number;
  onIndexChange: (index: number) => void;
  /** With `onPositionChange`, Back and Next move through build steps as well as slides. */
  step?: number;
  stepsOf?: (index: number) => number;
  isAuto?: (index: number, step: number) => boolean;
  onPositionChange?: (pos: DeckPosition) => void;
  actions?: ReactNode;
  renderSlide: RenderSlide;
  onEnd: () => void;
  shareUrl?: string;
  followerCount?: number;
  startedAt?: string | null;
  overlay?: ReactNode;
  extras?: ReactNode;
}

const NOW_WIDTH = 560;
const NEXT_WIDTH = 280;
const THUMB_WIDTH = 112;
const NOTES_MIN = 12;
const NOTES_MAX = 32;

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export function PresenterView({
  title,
  slideIds,
  notes,
  index,
  onIndexChange,
  step,
  stepsOf,
  isAuto,
  onPositionChange,
  actions,
  renderSlide,
  onEnd,
  shareUrl,
  followerCount,
  startedAt,
  overlay,
  extras,
}: PresenterViewProps) {
  const total = slideIds.length;
  const [now, setNow] = useState(() => Date.now());
  const [base, setBase] = useState(() => (startedAt ? Date.parse(startedAt) : Date.now()));
  const [noteSize, setNoteSize] = useState(16);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const here: DeckPosition = { index, step: step ?? 0 };
  const enterStep = useEnterStep(index, here.step);
  const steps = stepsOf ?? (() => 0);
  const move = (action: NavMove) => {
    if (onPositionChange) {
      const to = movePosition(action, here, total, steps, isAuto);
      if (!samePosition(here, to)) onPositionChange(to);
      return;
    }
    const next = nextIndex(action, index, total);
    if (next !== index) onIndexChange(next);
  };
  const moveRef = useRef(move);
  moveRef.current = move;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return;
      const action = navActionFor(e.key);
      if (!action || action === "exit") return;
      e.preventDefault();
      moveRef.current(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const copy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const slideId = slideIds[index];
  const nextPos = onPositionChange ? movePosition("next", here, total, steps) : { index: Math.min(index + 1, total), step: 0 };
  const nextId = nextPos.index !== index || nextPos.step !== here.step ? slideIds[nextPos.index] : undefined;
  const slideSteps = onPositionChange ? steps(index) : 0;
  const stepNext = nextId !== undefined && nextPos.index === index;
  const clock = new Date(now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-background text-foreground" data-testid="presenter-view">
      <header className="flex items-center gap-4 border-b border-border bg-os-nav px-4 py-2 text-sm">
        <span className="truncate font-semibold">{title}</span>
        <span className="text-muted-foreground">
          Slide {index + 1} of {total}
        </span>
        {slideSteps > 0 && (
          <span className="text-muted-foreground">
            Step {here.step} of {slideSteps}
          </span>
        )}
        <span className="flex items-center gap-1 text-muted-foreground">
          Elapsed <span className="tabular-nums text-foreground">{formatElapsed(now - base)}</span>
          <Button variant="ghost" size="sm" onClick={() => setBase(Date.now())}>
            Reset
          </Button>
        </span>
        <span className="ml-auto text-muted-foreground">{clock}</span>
        {followerCount != null && <span className="text-muted-foreground">{followerCount} following</span>}
        {shareUrl && (
          <Button variant="secondary" size="sm" onClick={copy}>
            {copied ? "Copied" : "Copy link"}
          </Button>
        )}
        {actions}
        <Button variant="secondary" tone="danger" size="sm" onClick={onEnd}>
          End
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 gap-4 p-4">
        <section className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Now</div>
          <div className="relative overflow-hidden rounded-os-item border border-border" style={{ width: NOW_WIDTH, aspectRatio: "16 / 9" }}>
            {slideId ? renderSlide(slideId, { width: NOW_WIDTH, step: onPositionChange ? here.step : undefined, enterStep }) : null}
            {overlay}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" disabled={index <= 0 && here.step <= 0} onClick={() => move("prev")}>
              <ChevronLeft className="size-icon" aria-hidden />
              Back
            </Button>
            <Button variant="primary" disabled={!nextId} onClick={() => move("next")}>
              {stepNext ? "Next step" : "Next slide"}
              <ChevronRight className="size-icon" aria-hidden />
            </Button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1" data-testid="filmstrip">
            {slideIds.map((id, i) => (
              <button
                key={id}
                type="button"
                aria-label={`Go to slide ${i + 1}`}
                aria-current={i === index ? "true" : undefined}
                onClick={() => (onPositionChange ? onPositionChange({ index: i, step: 0 }) : onIndexChange(i))}
                className={cn(
                  "shrink-0 overflow-hidden rounded-os-item border-2",
                  i === index ? "border-os-accent-ink" : "border-border hover:border-os-container-hi",
                )}
                style={{ width: THUMB_WIDTH, aspectRatio: "16 / 9" }}
              >
                {renderSlide(id, { width: THUMB_WIDTH, thumb: true })}
              </button>
            ))}
          </div>
        </section>

        <aside className="flex w-80 shrink-0 flex-col gap-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{stepNext ? "Next step" : "Next slide"}</div>
          <div
            className="flex items-center justify-center overflow-hidden rounded-os-item border border-border bg-card text-xs text-muted-foreground"
            style={{ width: NEXT_WIDTH, aspectRatio: "16 / 9" }}
          >
            {nextId ? renderSlide(nextId, { width: NEXT_WIDTH, step: onPositionChange ? nextPos.step : undefined, thumb: true }) : "End of deck"}
          </div>
          {extras}
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notes</span>
            <span className="flex items-center gap-1">
              <Button variant="ghost" size="sm" aria-label="Smaller notes" disabled={noteSize <= NOTES_MIN} onClick={() => setNoteSize((s) => s - 2)}>
                A−
              </Button>
              <Button variant="ghost" size="sm" aria-label="Larger notes" disabled={noteSize >= NOTES_MAX} onClick={() => setNoteSize((s) => s + 2)}>
                A+
              </Button>
            </span>
          </div>
          <div
            className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-os-item bg-card p-3 text-muted-foreground"
            style={{ fontSize: noteSize }}
            data-testid="notes"
          >
            {(slideId && notes[slideId]) || "No notes for this slide."}
          </div>
        </aside>
      </div>
    </div>
  );
}
