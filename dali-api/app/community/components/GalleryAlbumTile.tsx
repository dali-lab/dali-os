import { Link } from "react-router";
import { Layers } from "lucide-react";
import { albumContributorsLabel, galleryFeedHref, photoCount } from "~/community/lib/gallery";

type AlbumCoverProps = {
  albumId: string;
  title: string;
  count: number;
  imageUrl: string | null;
  width: number;
  height: number;
  color: string;
  subtitle: string;
  firstRow?: boolean;
};

/** A cover with two offset cards behind it, a count chip, the title and one line of detail. */
export function AlbumCover({
  albumId,
  title,
  count,
  imageUrl,
  width,
  height,
  color,
  subtitle,
  firstRow = false,
}: AlbumCoverProps) {
  const href = galleryFeedHref({ album: albumId });
  return (
    <article className="group/tile flex animate-gallery-tile flex-col gap-2" data-album-tile={albumId}>
      <Link
        to={href}
        aria-label={`${title}, ${photoCount(count)}`}
        className="relative block pt-3 focus-visible:outline-none"
      >
        <span aria-hidden className="absolute inset-x-6 top-0 h-6 rounded-os-item bg-os-container-hi/60" />
        <span aria-hidden className="absolute inset-x-3 top-1.5 h-6 rounded-os-item bg-os-container" />
        <span
          className="relative block overflow-hidden rounded-os-item group-focus-visible/tile:ring-2 group-focus-visible/tile:ring-os-accent"
          style={{ aspectRatio: `${width} / ${height}`, backgroundColor: color }}
        >
          {imageUrl && (
            <img
              src={imageUrl}
              alt=""
              loading={firstRow ? "eager" : "lazy"}
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-300 group-hover/tile:scale-[1.02]"
            />
          )}
          <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-[var(--os-on-art-chip)] px-2.5 py-1 text-xs font-semibold text-[var(--os-on-art-ink)]">
            <Layers className="h-3.5 w-3.5" aria-hidden />
            {photoCount(count)}
          </span>
        </span>
      </Link>
      <div className="flex flex-col px-0.5">
        <Link to={href} className="line-clamp-2 text-sm font-semibold text-foreground hover:underline">
          {title}
        </Link>
        {subtitle && <span className="truncate text-xs text-os-grey">{subtitle}</span>}
      </div>
    </article>
  );
}

export function AlbumFeedTile({
  tile,
  firstRow,
}: {
  tile: {
    albumId: string;
    title: string;
    count: number;
    imageUrl: string | null;
    width: number;
    height: number;
    color: string;
    contributors: { id: string; name: string }[];
    contributorCount: number;
  };
  firstRow?: boolean;
}) {
  return (
    <AlbumCover
      {...tile}
      subtitle={albumContributorsLabel(tile.contributors, tile.contributorCount)}
      firstRow={firstRow}
    />
  );
}
