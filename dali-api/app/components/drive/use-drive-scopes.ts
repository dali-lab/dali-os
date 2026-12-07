import { useCallback, useMemo, useRef, useState } from "react";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import type { DriveItem } from "~/drive/lib/drive.server";
import { FAVORITES_SPACE_KEY, SHARED_SPACE_KEY } from "~/drive/lib/drive-spaces";

type Tags = Record<string, string[]>;
type Fetched = { scopes: DriveTreeScope[]; itemTagIds: Tags };

const COPY_SPACES = [FAVORITES_SPACE_KEY, SHARED_SPACE_KEY];

function revive(item: DriveItem): DriveItem {
  const out = { ...item, updatedAt: new Date(item.updatedAt) } as DriveItem & { sharedAt?: Date };
  if (out.sharedAt) out.sharedAt = new Date(out.sharedAt);
  return out;
}

/** The drives with their contents, from the scope resource route (dates arrive as strings). */
export async function fetchDriveScopes(ids: string[], term: string | null): Promise<Fetched> {
  const params = new URLSearchParams({ scope: ids.join(",") });
  if (term) params.set("term", term);
  const res = await fetch(`/api/drive/scope?${params}`, { credentials: "include" });
  if (!res.ok) throw new Error(`Drive load failed (${res.status})`);
  const body = (await res.json()) as Fetched;
  return {
    itemTagIds: body.itemTagIds,
    scopes: body.scopes.map((s) => ({ ...s, items: s.items.map(revive) })),
  };
}

/**
 * The drives to refetch after a write: those named that are loaded, plus the
 * Favorites and Shared with me listings when loaded, since they hold copies of
 * the same items. No names means every loaded drive.
 */
export function refreshTargets(scopes: DriveTreeScope[], ids?: string[]): string[] {
  const loaded = scopes.filter((s) => s.loaded !== false).map((s) => s.id);
  if (!ids) return loaded;
  const named = new Set(ids);
  return loaded.filter((id) => named.has(id) || COPY_SPACES.includes(id));
}

type Store = { owner: DriveTreeScope[]; scopes: Map<string, DriveTreeScope>; tags: Map<string, Tags> };

const emptyStore = (owner: DriveTreeScope[]): Store => ({ owner, scopes: new Map(), tags: new Map() });

/**
 * The Drive's drives as the browser sees them: the loader's list (with the
 * open drive filled), plus any drive fetched since, cached by id. A fresh
 * loader result starts the cache over. Writes refetch only the drives they
 * touched; favorites patch in place.
 */
export function useDriveScopes({
  loaderScopes,
  loaderTags,
  term,
  onError,
}: {
  loaderScopes: DriveTreeScope[];
  loaderTags: Tags;
  term: string | null;
  onError?: (scopeIds: string[]) => void;
}) {
  const [store, setStore] = useState<Store>(() => emptyStore(loaderScopes));
  let live = store;
  if (store.owner !== loaderScopes) {
    live = emptyStore(loaderScopes);
    setStore(live);
  }

  const scopes = useMemo(() => loaderScopes.map((s) => live.scopes.get(s.id) ?? s), [loaderScopes, live.scopes]);
  const itemTagIds = useMemo(() => {
    const merged: Tags = { ...loaderTags };
    for (const tags of live.tags.values()) Object.assign(merged, tags);
    return merged;
  }, [loaderTags, live.tags]);

  const latest = useRef({ scopes, owner: loaderScopes, term, onError });
  latest.current = { scopes, owner: loaderScopes, term, onError };
  const mirror = useRef(new Map<string, DriveTreeScope>());
  mirror.current = live.scopes;
  const inflight = useRef(new Map<string, Promise<void>>());
  const generation = useRef(new Map<string, number>());
  const failed = useRef(new Set<string>());
  const [pending, setPending] = useState(0);

  const currentScopes = useCallback(
    () => latest.current.scopes.map((s) => mirror.current.get(s.id) ?? s),
    [],
  );

  const load = useCallback(async (ids: string[]): Promise<void> => {
    if (ids.length === 0) return;
    const owner = latest.current.owner;
    const stamp = new Map(ids.map((id) => [id, (generation.current.get(id) ?? 0) + 1]));
    for (const [id, n] of stamp) generation.current.set(id, n);
    let work!: Promise<void>;
    work = (async () => {
      setPending((n) => n + 1);
      try {
        const fetched = await fetchDriveScopes(ids, latest.current.term);
        if (latest.current.owner !== owner) return;
        for (const id of ids) failed.current.delete(id);
        const fresh = fetched.scopes.filter((s) => generation.current.get(s.id) === stamp.get(s.id));
        mirror.current = new Map(mirror.current);
        for (const s of fresh) mirror.current.set(s.id, s);
        setStore((prev) => {
          if (prev.owner !== owner) return prev;
          const nextScopes = new Map(prev.scopes);
          const nextTags = new Map(prev.tags);
          for (const s of fresh) {
            nextScopes.set(s.id, s);
            nextTags.set(s.id, Object.fromEntries(s.items.filter((i) => fetched.itemTagIds[i.id]).map((i) => [i.id, fetched.itemTagIds[i.id]])));
          }
          return { owner, scopes: nextScopes, tags: nextTags };
        });
      } catch {
        for (const id of ids) failed.current.add(id);
        latest.current.onError?.(ids);
      } finally {
        setPending((n) => n - 1);
        for (const id of ids) if (inflight.current.get(id) === work) inflight.current.delete(id);
      }
    })();
    for (const id of ids) inflight.current.set(id, work);
    await work;
  }, []);

  /** Loads the drives not loaded yet; resolves with each of them filled. */
  const ensure = useCallback(
    async (ids: string[]): Promise<Map<string, DriveTreeScope>> => {
      const now = currentScopes();
      const needed = ids.filter((id) => now.find((s) => s.id === id)?.loaded === false);
      const waiting = needed.flatMap((id) => inflight.current.get(id) ?? []);
      await Promise.all([...waiting, load(needed.filter((id) => !inflight.current.has(id)))]);
      const after = currentScopes();
      return new Map(after.filter((s) => ids.includes(s.id) && s.loaded !== false).map((s) => [s.id, s]));
    },
    [currentScopes, load],
  );

  /** Whether an automatic load of this drive has already failed, so an effect does not retry it in a loop. */
  const hasFailed = useCallback((id: string) => failed.current.has(id), []);

  /** Refetches the loaded drives a write touched. */
  const refresh = useCallback(
    (ids?: string[]) => load(refreshTargets(currentScopes(), ids)),
    [currentScopes, load],
  );

  /** Changes an item wherever it is listed, without waiting for the server. */
  const patchItem = useCallback(
    (itemId: string, patch: Partial<DriveItem>) => {
      const next = new Map(mirror.current);
      for (const s of currentScopes()) {
        if (s.loaded === false || !s.items.some((i) => i.id === itemId)) continue;
        next.set(s.id, { ...s, items: s.items.map((i) => (i.id === itemId ? ({ ...i, ...patch } as DriveItem) : i)) });
      }
      mirror.current = next;
      setStore((prev) => (prev.owner === latest.current.owner ? { ...prev, scopes: next } : prev));
    },
    [currentScopes],
  );

  return { scopes, itemTagIds, loading: pending > 0, ensure, refresh, patchItem, hasFailed, currentScopes };
}
