import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Loader2, Pause, Play, RotateCcw, X } from "lucide-react";
import { cn } from "~/lib/cn";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Z } from "~/components/ui/z";
import { SLIDESHOW_IDLE_MS, SLIDESHOW_INTERVAL_MS, galleryByline } from "~/community/lib/gallery";

export type SlideshowPhoto = {
  id: string;
  displayUrl: string;
  caption: string | null;
  author: { name: string; classYear: number | null };
};

const CONTROL = "h-10 w-10 rounded-os-item bg-card";

export function GallerySlideshow({
  title,
  total,
  photos,
  hasMore,
  loadingMore,
  onNeedMore,
  onClose,
}: {
  title: string;
  total: number;
  photos: SlideshowPhoto[];
  hasMore: boolean;
  loadingMore: boolean;
  onNeedMore: () => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [active, setActive] = useState(true);
  const idle = useRef<number | undefined>(undefined);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const last = index >= photos.length - 1;
  const atEnd = last && !hasMore;
  const waiting = last && hasMore;
  const photo = photos[Math.min(index, photos.length - 1)];

  const wake = useCallback(() => {
    setActive(true);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => setActive(false), SLIDESHOW_IDLE_MS);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(idle.current);
  }, [wake]);

  const next = useCallback(() => setIndex((i) => Math.min(i + 1, photos.length - 1)), [photos.length]);
  const prev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);
  const replay = () => {
    setIndex(0);
    setPlaying(true);
  };

  useEffect(() => {
    if (!playing || atEnd || waiting) return;
    const timer = window.setTimeout(next, SLIDESHOW_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [playing, atEnd, waiting, index, next]);

  useEffect(() => {
    if (atEnd) setPlaying(false);
  }, [atEnd]);

  const requestedAt = useRef(-1);
  useEffect(() => {
    if (!hasMore || loadingMore || index < photos.length - 3 || requestedAt.current === photos.length) return;
    requestedAt.current = photos.length;
    onNeedMore();
  }, [hasMore, loadingMore, index, photos.length, onNeedMore]);

  useEffect(() => {
    for (const p of photos.slice(index + 1, index + 3)) new Image().src = p.displayUrl;
  }, [index, photos]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      wake();
      if (e.key === "Escape") closeRef.current();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [wake, next, prev]);

  useEffect(() => {
    const el = root.current;
    let entered = false;
    void el?.requestFullscreen?.().then(() => (entered = true)).catch(() => {});
    const onChange = () => {
      if (entered && !document.fullscreenElement) closeRef.current();
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      entered = false;
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  if (!photo) return null;
  const shown = Math.min(index + 1, photos.length);
  const of = Math.max(total, photos.length);
  const fade = cn("transition-opacity duration-open", active ? "opacity-100" : "pointer-events-none opacity-0");

  return createPortal(
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} slideshow`}
      onMouseMove={wake}
      onFocusCapture={wake}
      className={cn("fixed inset-0 flex flex-col bg-background text-foreground", Z.takeoverTop)}
    >
      <div className={cn("flex items-center gap-3 px-8 py-6", fade)}>
        <span className="text-base font-semibold">{title}</span>
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {shown} of {of}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <IconButton
            label={playing ? "Pause" : "Play"}
            icon={playing ? Pause : Play}
            className={CONTROL}
            onClick={() => (atEnd ? replay() : setPlaying((p) => !p))}
          />
          <IconButton label="Close" icon={X} className={CONTROL} onClick={() => closeRef.current()} />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center gap-4 px-8">
        <IconButton
          label="Previous photo"
          icon={ChevronLeft}
          className={cn(CONTROL, fade)}
          disabled={index === 0}
          onClick={prev}
        />
        <div className="relative flex h-full min-w-0 flex-1 items-center justify-center">
          <img
            key={photo.id}
            src={photo.displayUrl}
            alt={photo.caption ?? `Photo by ${photo.author.name}`}
            className="max-h-full max-w-full rounded-os-item object-contain"
          />
          {waiting && (
            <Loader2 className="absolute size-icon-xl animate-spin text-muted-foreground" aria-label="Loading more photos" />
          )}
        </div>
        <IconButton
          label="Next photo"
          icon={ChevronRight}
          className={cn(CONTROL, fade)}
          disabled={atEnd}
          onClick={next}
        />
      </div>

      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 px-8 py-6", fade)}>
        <div className="flex min-w-0 flex-1 items-baseline gap-3">
          {photo.caption && <span className="truncate text-sm font-semibold">{photo.caption}</span>}
          <span className="shrink-0 text-xs text-muted-foreground">
            {galleryByline(photo.author.name, photo.author.classYear)}
          </span>
        </div>
        {atEnd && (
          <Button variant="secondary" onClick={replay}>
            <RotateCcw className="size-icon" aria-hidden />
            Play again
          </Button>
        )}
        <div
          className="h-1 w-48 shrink-0 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Position in album"
          aria-valuemin={1}
          aria-valuemax={of}
          aria-valuenow={shown}
        >
          <div className="h-full bg-foreground" style={{ width: `${(shown / of) * 100}%` }} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
