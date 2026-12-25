import { useNavigate } from "react-router";
import { BookImage, Images, Plus } from "lucide-react";
import { FilterBar } from "~/components/FilterBar";
import { PageTabRow } from "~/components/os-page";
import { Button } from "~/components/ui/Button";
import type { GalleryPerson } from "~/community/lib/gallery.server";
import { galleryFeedHref } from "~/community/lib/gallery";
import { GallerySearch, type GallerySearchResults } from "./GallerySearch";
import { useGalleryFilterColumns } from "./GalleryFilterMenu";

export const GALLERY_TAB_LABELS = { feed: "Posts", albums: "Albums" };

export function GalleryNavRow({
  albums = false,
  postLabel = "Post",
  person = null,
  term = null,
  userId = null,
  results = null,
  onPost,
}: {
  albums?: boolean;
  postLabel?: string;
  /** Set when the feed is filtered to one person's posts. */
  person?: GalleryPerson | null;
  /** The term code the feed is filtered to. */
  term?: string | null;
  /** The viewer, whose own pill reads "You". */
  userId?: string | null;
  results?: GallerySearchResults | null;
  onPost: () => void;
}) {
  const navigate = useNavigate();
  const q = results?.q ?? "";
  const by = person?.id ?? null;
  const columns = useGalleryFilterColumns({ active: { by, term, q }, person, userId });

  return (
    <div className="flex flex-col gap-6">
      <PageTabRow
        label="Gallery"
        tabs={[
          { label: GALLERY_TAB_LABELS.feed, icon: Images, active: !albums, href: galleryFeedHref({ q }) },
          { label: GALLERY_TAB_LABELS.albums, icon: BookImage, active: albums, href: galleryFeedHref({ view: "albums" }) },
        ]}
        controls={[{ key: "post", label: postLabel, icon: Plus, primary: true, onClick: onPost }]}
      />
      <FilterBar
        lead={<GallerySearch filters={{ by, term }} results={results} />}
        columns={columns}
        onClearAll={() => navigate(galleryFeedHref({ q }))}
      />
    </div>
  );
}

export function GalleryPostButton({
  onClick,
  label = "Post",
  className,
}: {
  onClick: () => void;
  label?: string;
  className?: string;
}) {
  return (
    <Button onClick={onClick} className={className}>
      <Plus className="size-icon" aria-hidden />
      {label}
    </Button>
  );
}
