import { useId, useState } from "react";
import { ArrowUpRight, Image as ImageIcon, X } from "lucide-react";
import { Modal } from "~/components/Modal";
import { buttonClasses } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { snoozeOffered, type BannerFrequency, type BannerKind, type BannerTone } from "~/core/lib/banners";
import { Z } from "~/components/ui/z";

export type BannerView = {
  name: string;
  kind: BannerKind;
  mediaUrl: string | null;
  videoUrl: string | null;
  headline: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  tone: BannerTone;
  frequency: BannerFrequency;
  allowSnooze: boolean;
  author: string;
};

const TONE_SURFACE: Record<BannerTone, string> = {
  Accent: "bg-os-accent text-os-on-accent",
  Amber: "bg-os-amber text-background",
  Card: "bg-card text-foreground",
};

export const BANNER_CARD_WIDTH = 880;
export const POSTER_CARD_WIDTH = 480;

export const BANNER_CROP_ASPECT: Partial<Record<BannerKind, number>> = { Image: 16 / 9, Poster: 3 / 4, Video: 16 / 9 };

function hasBannerText(banner: Pick<BannerView, "headline" | "body" | "ctaLabel">) {
  return Boolean(banner.headline || banner.body || banner.ctaLabel);
}

export function bannerCardWidth(banner: BannerView) {
  return banner.kind === "Poster" ? POSTER_CARD_WIDTH : BANNER_CARD_WIDTH;
}

/** The banner's own content. `inert` keeps the editor preview from playing or navigating. */
export function BannerContent({
  banner,
  inert = false,
  onCta,
}: {
  banner: BannerView;
  inert?: boolean;
  onCta?: () => void;
}) {
  const onTone = banner.kind === "Text" && banner.tone !== "Card";
  const toneInk = banner.tone === "Accent" ? "text-os-on-accent" : "text-background";
  const text = hasBannerText(banner) && (
    <div className="flex flex-col gap-3">
      {banner.headline && (
        <h2
          className={cn(
            "font-heading font-semibold leading-tight",
            banner.kind === "Text" ? "text-4xl md:text-5xl" : banner.kind === "Poster" ? "text-2xl" : "text-3xl",
            onTone ? toneInk : "text-foreground",
          )}
        >
          {banner.headline}
        </h2>
      )}
      {banner.body && (
        <p className={cn("max-w-prose whitespace-pre-line text-base leading-relaxed", onTone ? `${toneInk} opacity-80` : "text-muted-foreground")}>
          {banner.body}
        </p>
      )}
      {banner.ctaLabel && (
        <div className="mt-2">
          <a
            href={inert ? undefined : banner.ctaUrl || undefined}
            target={banner.ctaUrl.startsWith("https://") ? "_blank" : undefined}
            rel="noreferrer"
            onClick={(e) => {
              if (inert) e.preventDefault();
              else onCta?.();
            }}
            className={
              onTone
                ? "inline-flex items-center gap-1.5 rounded-full bg-popover px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-os-nav"
                : buttonClasses("primary")
            }
          >
            {banner.ctaLabel}
            <ArrowUpRight className="size-icon" />
          </a>
        </div>
      )}
    </div>
  );

  const media = (aspect: string) =>
    banner.mediaUrl ? (
      <img src={banner.mediaUrl} alt={banner.headline || banner.name} className={cn("h-full w-full object-cover", aspect)} />
    ) : (
      <div className={cn("flex h-full w-full flex-col items-center justify-center gap-2 bg-os-well text-sm text-os-muted", aspect)}>
        <ImageIcon className="size-icon-xl" />
        Add an image
      </div>
    );

  if (banner.kind === "Text") {
    return <div className={cn("px-8 py-12 md:px-14 md:py-16", TONE_SURFACE[banner.tone])}>{text}</div>;
  }
  if (banner.kind === "Poster") {
    const maxHeight = text ? "max-h-[60vh]" : "max-h-[80vh]";
    return (
      <div className="bg-card">
        {banner.mediaUrl ? (
          <div className="flex justify-center bg-os-well">
            <img
              src={banner.mediaUrl}
              alt={banner.headline || banner.name}
              className={cn("block h-auto w-full object-contain", maxHeight)}
            />
          </div>
        ) : (
          media(cn("aspect-[3/4]", maxHeight))
        )}
        {text && <div className="p-6">{text}</div>}
      </div>
    );
  }
  if (banner.kind === "Video") {
    return (
      <div className="bg-card">
        {banner.videoUrl ? (
          <video
            key={banner.videoUrl}
            src={banner.videoUrl}
            poster={banner.mediaUrl || undefined}
            controls={!inert}
            autoPlay={!inert}
            muted
            playsInline
            className="aspect-video w-full bg-black object-cover"
          />
        ) : (
          media("aspect-video")
        )}
        {text && <div className="p-8">{text}</div>}
      </div>
    );
  }
  return (
    <div className="bg-card">
      {media("aspect-[16/9]")}
      {text && <div className="p-8">{text}</div>}
    </div>
  );
}

/** The footer under the content: the snooze checkbox (when offered) or who it's from, and Close. */
export function BannerFooter({
  banner,
  snooze,
  onSnoozeChange,
  onClose,
}: {
  banner: BannerView;
  snooze?: boolean;
  onSnoozeChange?: (v: boolean) => void;
  onClose?: () => void;
}) {
  const os = useOsChrome();
  return (
    <div className="flex items-center justify-between gap-4 border-t border-border bg-card px-6 py-4">
      {snoozeOffered(banner) ? (
        <Checkbox
          tone="os"
          checked={snooze ?? false}
          onChange={(e) => onSnoozeChange?.(e.target.checked)}
          disabled={!onSnoozeChange}
          label={<span className="text-sm text-muted-foreground">Don't show again today</span>}
        />
      ) : (
        <span className="text-xs text-os-muted">From {banner.author}</span>
      )}
      <button type="button" className={buttonClasses("secondary")} onClick={onClose} tabIndex={onClose ? undefined : -1}>
        Close
      </button>
    </div>
  );
}

/** The full-screen banner over DALI OS. In preview it says so and records nothing. */
export function BannerOverlay({
  banner,
  preview = false,
  onClose,
  onCta,
}: {
  banner: BannerView;
  preview?: boolean;
  onClose: (snoozeToday: boolean) => void;
  onCta?: () => void;
}) {
  const titleId = useId();
  const [snooze, setSnooze] = useState(false);
  return (
    <Modal
      open
      onClose={() => onClose(false)}
      labelledBy={titleId}
      layer={Z.popover}
      containerClassName={cn(
        "relative isolate my-auto w-full overflow-hidden rounded-os-card border border-border bg-popover shadow-[0_24px_64px_var(--color-os-shadow)]",
        bannerCardWidth(banner) === POSTER_CARD_WIDTH ? "max-w-[480px]" : "max-w-[880px]",
      )}
    >
      <span id={titleId} className="sr-only">
        {banner.headline || banner.name}
      </span>
      <button
        type="button"
        onClick={() => onClose(snooze)}
        aria-label="Close banner"
        className="absolute right-4 top-4 z-[1] flex h-9 w-9 items-center justify-center rounded-full bg-[var(--os-on-art-chip)] text-[var(--os-on-art-ink)] transition-colors hover:bg-[var(--os-on-art-chip-hover)]"
      >
        <X className="size-icon" />
      </button>
      {preview && (
        <span className="absolute left-4 top-4 z-[1] rounded-full bg-[var(--os-on-art-chip)] px-3 py-1 text-xs font-semibold text-[var(--os-on-art-ink)]">
          Preview. This is what viewers see
        </span>
      )}
      <BannerContent banner={banner} onCta={onCta} />
      <BannerFooter banner={banner} snooze={snooze} onSnoozeChange={setSnooze} onClose={() => onClose(snooze)} />
    </Modal>
  );
}
