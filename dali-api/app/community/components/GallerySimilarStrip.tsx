import { Link } from "react-router";
import type { SimilarStrip } from "~/community/lib/gallery.server";
import { albumDateLabel, galleryFeedHref, photoCount } from "~/community/lib/gallery";
import { galleryPostHref } from "./GalleryMasonry";

/** A row of photos from the same album or upload set as the post being viewed. */
export function GallerySimilarStrip({ strip }: { strip: SimilarStrip }) {
  const title = strip.kind === "album" ? `More from ${strip.title}` : "More from this set";
  return (
    <section aria-label={title} className="flex flex-col gap-3 border-b border-os-container pb-6">
      <h2 className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-heading text-base font-semibold text-foreground">{title}</span>
        {strip.kind === "album" && (
          <span className="text-sm text-os-grey">
            {photoCount(strip.count)}
            {strip.date ? ` · ${albumDateLabel(strip.date)}` : ""}
          </span>
        )}
      </h2>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {strip.posts.map((p) => (
          <Link
            key={p.id}
            to={galleryPostHref(p.id)}
            aria-label={p.caption ?? `Photo by ${p.author.name}`}
            className="block h-24 shrink-0 overflow-hidden rounded-os-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent md:h-[120px]"
            style={{ aspectRatio: `${p.width} / ${p.height}`, backgroundColor: p.color }}
          >
            <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
          </Link>
        ))}
        {strip.kind === "album" && (
          <Link
            to={galleryFeedHref({ album: strip.albumId })}
            className="flex h-24 w-24 shrink-0 items-center justify-center rounded-os-item bg-os-container px-2 text-center text-sm font-semibold text-os-accent hover:bg-os-container-hi/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent md:h-[120px] md:w-[148px]"
          >
            Open album
          </Link>
        )}
      </div>
    </section>
  );
}
