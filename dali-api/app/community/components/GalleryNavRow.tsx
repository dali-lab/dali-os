import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { CalendarDays, Plus, X } from "lucide-react";
import { Segmented } from "~/components/ui/Segmented";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import type { GalleryPerson } from "~/community/lib/gallery.server";
import { galleryFeedHref } from "~/community/lib/gallery";
import { GallerySearch, type GallerySearchResults } from "./GallerySearch";
import { GalleryFilterMenu } from "./GalleryFilterMenu";

/** The gallery's one nav row: All · Albums, Filter and its pills, search, and Post. Same on the feed and a post page. */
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
  const personLabel = person && (person.id === userId ? "You" : person.name);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<"all" | "albums">
          value={albums ? "albums" : "all"}
          onChange={(next) => navigate(next === "albums" ? galleryFeedHref({ view: "albums" }) : galleryFeedHref({ q }))}
          ariaLabel="Show"
          size="md"
          options={[
            { value: "all", label: "All" },
            { value: "albums", label: "Albums" },
          ]}
        />
      </div>
      <GallerySearch filters={{ by, term }} results={results} />
      <div className="flex flex-wrap items-center gap-2">
        <GalleryFilterMenu active={{ by, term, q }} userId={userId} />
        {(person || term) && (
          <div className="flex basis-full flex-wrap items-center gap-2 sm:basis-auto">
            {person && personLabel && (
              <FilterPill
                icon={<Avatar size="compact" name={person.name} photoUrl={person.photoUrl} />}
                label={personLabel}
                clearLabel={person.id === userId ? "Stop showing only your posts" : `Stop showing only ${person.name}'s posts`}
                onClear={() => navigate(galleryFeedHref({ term, q }))}
              />
            )}
            {term && (
              <FilterPill
                icon={<CalendarDays className="h-3.5 w-3.5 text-os-grey" aria-hidden />}
                label={term}
                clearLabel={`Stop showing only ${term}`}
                onClear={() => navigate(galleryFeedHref({ by, q }))}
              />
            )}
          </div>
        )}
      </div>
      <GalleryPostButton onClick={onPost} label={postLabel} className="ml-auto" />
    </div>
  );
}

function FilterPill({
  icon,
  label,
  clearLabel,
  onClear,
}: {
  icon: ReactNode;
  label: string;
  clearLabel: string;
  onClear: () => void;
}) {
  return (
    <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card pl-2 pr-1 text-sm text-foreground">
      {icon}
      {label}
      <IconButton label={clearLabel} icon={X} onClick={onClear} iconClassName="h-3.5 w-3.5" />
    </span>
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
      <Plus className="h-4 w-4" aria-hidden />
      {label}
    </Button>
  );
}
