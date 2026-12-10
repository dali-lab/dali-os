import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { GalleryPostButton } from "~/community/components/GalleryNavRow";
import { NoSearchMatches } from "~/community/components/GallerySearchResults";

export function EmptyFeed({
  mine,
  q,
  contentSearch,
  onPost,
}: {
  mine: boolean;
  q: string;
  contentSearch: boolean;
  onPost: () => void;
}) {
  if (q) return <NoSearchMatches q={q} contentSearch={contentSearch} />;
  return (
    <EmptyState
      art="photo"
      className="py-16"
      title={mine ? "You haven't posted yet" : "Nothing posted yet"}
      actions={<GalleryPostButton onClick={onPost} label={mine ? "Post a photo" : "Post the first one"} />}
    >
      {mine ? "Share a photo from the lab." : "Photos from the lab show up here for members, staff and alumni."}
    </EmptyState>
  );
}

export function EmptyAlbum({ q, onPost }: { q: string; onPost: () => void }) {
  if (q) {
    return (
      <EmptyState art="search" className="py-16" title="No photos match">
        {`No photos in this album match "${q}".`}
      </EmptyState>
    );
  }
  return (
    <EmptyState
      art="photo-grid"
      className="py-16"
      title="No photos in this album yet"
      actions={<GalleryPostButton onClick={onPost} label="Add photos" />}
    >
      Photos added to this album show up here.
    </EmptyState>
  );
}
