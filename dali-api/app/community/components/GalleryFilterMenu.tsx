import { useEffect, useState, type ReactNode } from "react";
import { useFetcher, useNavigate } from "react-router";
import { CalendarDays, ChevronDown, ListFilter, Loader2 } from "lucide-react";
import { cn } from "~/lib/cn";
import { Avatar } from "~/components/ui/Avatar";
import { SearchInput } from "~/components/ui/SearchInput";
import { Popover } from "~/components/ui/floating";
import { OS_PANEL_CLASS, filterPillClass } from "~/components/ui/floating/styles";
import type { GalleryFilters } from "~/community/lib/gallery.server";
import { galleryFeedHref } from "~/community/lib/gallery";

export type ActiveFilters = { by: string | null; term: string | null; q: string };

/** One Filter button: people and terms, each pick a pill. */
export function GalleryFilterMenu({ active, userId }: { active: ActiveFilters; userId: string | null }) {
  return (
    <Popover
      ariaLabel="Filter"
      panelClassName={cn(OS_PANEL_CLASS, "flex w-72 flex-col gap-1")}
      trigger={(open) => (
        <button type="button" className={cn(filterPillClass(), "shrink-0 gap-2 px-3", open && "bg-os-accent/15 text-os-accent")}>
          <ListFilter className="h-3.5 w-3.5" aria-hidden />
          Filter
          <ChevronDown className="h-3.5 w-3.5 text-os-grey" aria-hidden />
        </button>
      )}
    >
      {(close) => <FilterPanel active={active} userId={userId} onPicked={close} />}
    </Popover>
  );
}

function FilterPanel({
  active,
  userId,
  onPicked,
}: {
  active: ActiveFilters;
  userId: string | null;
  onPicked: () => void;
}) {
  const fetcher = useFetcher<GalleryFilters>();
  const navigate = useNavigate();
  const [find, setFind] = useState("");

  useEffect(() => {
    const params = new URLSearchParams();
    if (active.by) params.set("by", active.by);
    if (active.term) params.set("term", active.term);
    fetcher.load(`/community/gallery/filters?${params}`);
    // Once per opening, with the filters that were on when it opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (next: Partial<ActiveFilters>) => {
    onPicked();
    navigate(galleryFeedHref({ ...active, ...next }));
  };

  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const people = (fetcher.data?.people ?? []).filter((p) =>
    words.every((w) => p.name.toLowerCase().includes(w) || (p.id === userId && "you".startsWith(w))),
  );
  const terms = fetcher.data?.terms ?? [];

  return (
    <>
      <SearchInput
        size="sm"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="Find a person"
        aria-label="Find a person"
        autoFocus
      />
      {!fetcher.data ? (
        <div className="flex justify-center py-6 text-os-grey">
          <Loader2 className="h-4 w-4 animate-spin" aria-label="Loading filters" />
        </div>
      ) : (
        <>
          <Section label="People">
            {people.length === 0 ? (
              <p className="px-3 py-2 text-sm text-os-grey">No one by that name has posted.</p>
            ) : (
              people.map((p) => (
                <Row
                  key={p.id}
                  selected={active.by === p.id}
                  count={p.postCount}
                  onClick={() => pick({ by: p.id })}
                  icon={<Avatar size="compact" name={p.name} photoUrl={p.photoUrl} />}
                  label={p.id === userId ? "You" : p.name}
                />
              ))
            )}
          </Section>
          {!words.length && terms.length > 0 && (
            <>
              <div className="mx-1.5 my-1 h-px bg-border" aria-hidden />
              <Section label="Term">
                {terms.map((t) => (
                  <Row
                    key={t.code}
                    selected={active.term === t.code}
                    count={t.count}
                    onClick={() => pick({ term: t.code })}
                    icon={<CalendarDays className="h-4 w-4 text-os-grey" aria-hidden />}
                    label={t.code}
                  />
                ))}
              </Section>
            </>
          )}
        </>
      )}
    </>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col">
      <span className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-widest text-os-grey">{label}</span>
      {children}
    </div>
  );
}

function Row({
  icon,
  label,
  count,
  selected,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  count: number;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn("flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm text-foreground transition-colors", selected ? "bg-os-well" : "hover:bg-os-well")}
    >
      <span className="flex w-6 shrink-0 justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="shrink-0 text-xs tabular-nums text-os-grey">{count}</span>
    </button>
  );
}
