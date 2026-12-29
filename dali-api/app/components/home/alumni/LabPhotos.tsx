import { Link } from "react-router";
import { galleryPostHref } from "~/community/components/GalleryMasonry";
import { HomeSection } from "./HomeSection";

export type HomePhoto = {
  id: string;
  imageUrl: string;
  displayUrl: string | null;
  color: string | null;
  caption: string | null;
  author: { name: string };
};

type Shape = [width: number, height: number];
const LEAD: Shape[] = [[388, 290], [240, 290]];
const THIRDS: Shape[] = [[204, 222], [204, 222], [204, 222]];

/** How each number of photos fills the column, a row at a time. */
const ROWS: Record<number, Shape[][]> = {
  1: [[[640, 400]]],
  2: [LEAD],
  3: [THIRDS],
  4: [LEAD, [[240, 222], [388, 222]]],
  5: [LEAD, THIRDS],
};
export const HOME_PHOTO_LIMIT = 5;

export function LabPhotos({ photos }: { photos: HomePhoto[] }) {
  const shown = photos.slice(0, HOME_PHOTO_LIMIT);
  const queue = [...shown];
  const rows = (ROWS[shown.length] ?? []).map((shapes) =>
    shapes.map((shape) => ({ shape, photo: queue.shift()! })),
  );
  return (
    <HomeSection title="Around the lab" link={{ label: "Gallery", to: "/community/gallery" }}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No photos in the gallery yet.</p>
      ) : (
        <div className="flex flex-col gap-3.5">
          {rows.map((row) => (
            <div key={row[0].photo.id} className="flex gap-3">
              {row.map(({ shape, photo }) => (
                <Photo key={photo.id} photo={photo} shape={shape} />
              ))}
            </div>
          ))}
        </div>
      )}
    </HomeSection>
  );
}

function Photo({ photo, shape: [width, height] }: { photo: HomePhoto; shape: Shape }) {
  return (
    <Link
      to={galleryPostHref(photo.id)}
      style={{ flexGrow: width }}
      className="group flex min-w-0 basis-0 flex-col gap-1.5"
    >
      <img
        src={photo.displayUrl ?? photo.imageUrl}
        alt={photo.caption ? "" : `Photo by ${photo.author.name}`}
        decoding="async"
        style={{ aspectRatio: `${width} / ${height}`, backgroundColor: photo.color ?? undefined }}
        className="w-full rounded-os-item object-cover transition-opacity group-hover:opacity-90"
      />
      {photo.caption && (
        <span className="truncate text-sm font-semibold text-foreground group-hover:underline">{photo.caption}</span>
      )}
    </Link>
  );
}
