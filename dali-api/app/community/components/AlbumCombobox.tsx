import { useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Combobox, type SelectOption } from "~/components/ui/floating";
import { OS_SELECT_TRIGGER_CLASS } from "~/components/ui/floating/styles";
import { GALLERY_ALBUM_TITLE_MAX, parseAlbumTitle, photoCount } from "~/community/lib/gallery";

export type AlbumSelection = { id?: string; title: string };
type AlbumHit = { id: string; title: string; count: number };

const NONE = "";
const SEARCH_DEBOUNCE_MS = 200;
const optionFor = (a: AlbumHit): SelectOption => ({
  value: `id:${a.id}`,
  label: a.title,
  description: photoCount(a.count),
});

/** What the list shows for a typed query: an exact title match stands alone, with no create row. */
export function albumOptionsFor(hits: AlbumHit[], query: string, selected: AlbumSelection | null): SelectOption[] {
  const typed = query.trim();
  const exact = typed ? hits.find((h) => h.title.toLowerCase() === typed.toLowerCase()) : undefined;
  if (exact) return [optionFor(exact)];
  const rows = hits.map(optionFor);
  return typed || !selected ? rows : [{ value: NONE, label: "No album" }, ...rows];
}

export function newAlbumOption(query: string, hits: AlbumHit[]): SelectOption | null {
  const title = parseAlbumTitle(query);
  if (!title || hits.some((h) => h.title.toLowerCase() === title.toLowerCase())) return null;
  return { value: `new:${title}`, label: `New album "${title}"`, icon: <Plus className="h-3.5 w-3.5" aria-hidden /> };
}

/** Search albums by title, or type a new name. Empty value means no album. */
export function AlbumCombobox({
  value,
  onChange,
  autoFocus,
}: {
  value: AlbumSelection | null;
  onChange: (next: AlbumSelection | null) => void;
  autoFocus?: boolean;
}) {
  const [hits, setHits] = useState<AlbumHit[]>([]);
  const [query, setQuery] = useState("");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        const res = await fetch(`/community/gallery/albums?q=${encodeURIComponent(query.trim())}`, {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (res.ok) setHits(((await res.json()) as { albums: AlbumHit[] }).albums);
      } catch {
        // A failed search leaves the last results in place.
      }
    }, query ? SEARCH_DEBOUNCE_MS : 0);
    return () => {
      window.clearTimeout(timer.current);
      controller.abort();
    };
  }, [query]);

  const options = useMemo(() => albumOptionsFor(hits, query, value), [hits, query, value]);

  return (
    <Combobox
      value={value ? (value.id ? `id:${value.id}` : `new:${value.title}`) : NONE}
      displayValue={value?.title ?? ""}
      options={options}
      filterLocally={false}
      ariaLabel="Album"
      placeholder="Optional"
      autoFocus={autoFocus}
      emptyLabel="No albums yet. Type a name to start one."
      className={`${OS_SELECT_TRIGGER_CLASS} w-full`}
      onQueryChange={(q) => setQuery(q.slice(0, GALLERY_ALBUM_TITLE_MAX + 20))}
      allowCustom={(q) => newAlbumOption(q, hits)}
      onChange={(v) => {
        if (v === NONE) return onChange(null);
        if (v.startsWith("new:")) return onChange({ title: v.slice(4) });
        const hit = hits.find((h) => `id:${h.id}` === v);
        if (hit) onChange({ id: hit.id, title: hit.title });
      }}
    />
  );
}
