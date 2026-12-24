import { useEffect } from "react";
import { useFetcher, useNavigate } from "react-router";
import { CalendarDays, Loader2, UserRound } from "lucide-react";
import type { FilterBarColumn } from "~/components/FilterBar";
import { Avatar } from "~/components/ui/Avatar";
import { MultiSelectList } from "~/components/ui/floating";
import type { GalleryFilters, GalleryPerson } from "~/community/lib/gallery.server";
import { galleryFeedHref } from "~/community/lib/gallery";

export type ActiveFilters = { by: string | null; term: string | null; q: string };

/** The gallery's Person and Term filters. Their options load when a picker opens. */
export function useGalleryFilterColumns({
  active,
  person,
  userId,
}: {
  active: ActiveFilters;
  person: Pick<GalleryPerson, "id" | "name"> | null;
  userId: string | null;
}): FilterBarColumn[] {
  const navigate = useNavigate();
  const go = (next: Partial<ActiveFilters>) => navigate(galleryFeedHref({ ...active, ...next }));
  const column = (key: "by" | "term", label: string, icon: typeof UserRound, summary: string): FilterBarColumn => ({
    key,
    label,
    icon,
    count: active[key] ? 1 : 0,
    summary,
    onClear: () => go({ [key]: null }),
    renderPicker: ({ autoFocus }) => (
      <GalleryPicker
        kind={key}
        active={active}
        userId={userId}
        autoFocus={autoFocus}
        onPick={(value) => go({ [key]: value === active[key] ? null : value })}
      />
    ),
  });
  return [
    column("by", "Person", UserRound, person ? (person.id === userId ? "You" : person.name) : ""),
    column("term", "Term", CalendarDays, active.term ?? ""),
  ];
}

export function GalleryPicker({
  kind,
  active,
  userId,
  autoFocus,
  onPick,
}: {
  kind: "by" | "term";
  active: ActiveFilters;
  userId: string | null;
  autoFocus: boolean;
  onPick: (value: string) => void;
}) {
  const fetcher = useFetcher<GalleryFilters>();
  useEffect(() => {
    const params = new URLSearchParams();
    if (active.by) params.set("by", active.by);
    if (active.term) params.set("term", active.term);
    fetcher.load(`/community/gallery/filters?${params}`);
    // Once per opening, with the filters that were on when it opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!fetcher.data) {
    return (
      <div className="flex justify-center py-6 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-label="Loading filters" />
      </div>
    );
  }
  const counted = (count: number) => <span className="ml-auto pl-2 text-xs tabular-nums text-os-muted">{count}</span>;
  const options =
    kind === "by"
      ? fetcher.data.people.map((p) => ({
          value: p.id,
          label: p.id === userId ? `${p.name} (you)` : p.name,
          icon: <Avatar size="compact" name={p.name} photoUrl={p.photoUrl} />,
          trailing: counted(p.postCount),
        }))
      : fetcher.data.terms.map((t) => ({ value: t.code, label: t.code, trailing: counted(t.count) }));
  const value = active[kind];
  return (
    <MultiSelectList
      values={value ? [value] : []}
      options={options}
      onToggle={onPick}
      ariaLabel={kind === "by" ? "Person" : "Term"}
      searchPlaceholder={kind === "by" ? "Find a person" : "Find a term"}
      noMatchesLabel={kind === "by" ? "No one by that name has posted." : "No photos from that term."}
      autoFocus={autoFocus}
    />
  );
}
