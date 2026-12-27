import { useEffect, useRef, useState } from "react";

export type Place = { geonameId: number; name: string; region: string; country: string; label: string };

const DEBOUNCE_MS = 200;

export function usePlaceSearch() {
  const [places, setPlaces] = useState<Place[]>([]);
  const [query, setQuery] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      controller.current?.abort();
    },
    [],
  );

  function search(next: string) {
    setQuery(next);
    if (timer.current) clearTimeout(timer.current);
    controller.current?.abort();
    const q = next.trim();
    if (q.length < 2) {
      setPlaces([]);
      return;
    }
    timer.current = setTimeout(async () => {
      const ctl = new AbortController();
      controller.current = ctl;
      try {
        const res = await fetch(`/api/places/search?q=${encodeURIComponent(q)}`, { signal: ctl.signal });
        if (!res.ok) return;
        const body = (await res.json()) as { places: Place[] };
        setPlaces(body.places);
      } catch {
        return;
      }
    }, DEBOUNCE_MS);
  }

  return { places, query, search };
}
