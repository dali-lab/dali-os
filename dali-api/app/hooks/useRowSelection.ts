import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.closest("input, textarea, select, [contenteditable='true'], [role='dialog']") !== null;
}

export function selectRange(
  prev: ReadonlySet<string>,
  rowIds: readonly string[],
  anchorId: string | null,
  id: string,
  extend: boolean,
): Set<string> {
  const next = new Set(prev);
  const on = !prev.has(id);
  const a = extend && anchorId ? rowIds.indexOf(anchorId) : -1;
  const b = rowIds.indexOf(id);
  if (a < 0 || b < 0) {
    if (on) next.add(id);
    else next.delete(id);
    return next;
  }
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  for (const rid of rowIds.slice(lo, hi + 1)) {
    if (on) next.add(rid);
    else next.delete(rid);
  }
  return next;
}

export function useRowSelection(rowIds: readonly string[], { enabled = true }: { enabled?: boolean } = {}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const anchorRef = useRef<string | null>(null);
  const rowIdsRef = useRef(rowIds);
  rowIdsRef.current = rowIds;

  useEffect(() => {
    const here = new Set(rowIds);
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => here.has(id)));
      return next.size === prev.size ? prev : next;
    });
    if (anchorRef.current && !here.has(anchorRef.current)) anchorRef.current = null;
  }, [rowIds]);

  const selectedIds = useMemo(() => rowIds.filter((id) => selected.has(id)), [rowIds, selected]);
  const allSelected = rowIds.length > 0 && selectedIds.length === rowIds.length;
  const someSelected = selectedIds.length > 0 && !allSelected;

  const clear = useCallback(() => {
    setSelected(new Set());
    anchorRef.current = null;
  }, []);

  const replace = useCallback((ids: readonly string[]) => {
    setSelected(new Set(ids));
    anchorRef.current = null;
  }, []);

  const selectAll = useCallback(() => setSelected(new Set(rowIdsRef.current)), []);

  const toggleAll = useCallback(() => {
    if (allSelected) clear();
    else selectAll();
  }, [allSelected, clear, selectAll]);

  const toggle = useCallback((id: string, extend = false) => {
    const anchor = anchorRef.current;
    const ids = rowIdsRef.current;
    setSelected((prev) => selectRange(prev, ids, anchor, id, extend));
    anchorRef.current = id;
  }, []);

  const onRowChange = useCallback(
    (id: string) => (e: ChangeEvent<HTMLInputElement>) => toggle(id, (e.nativeEvent as MouseEvent).shiftKey === true),
    [toggle],
  );

  const hasSelection = selected.size > 0;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape" && hasSelection) {
        clear();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "a") {
        if (isTypingTarget(e.target) || rowIdsRef.current.length === 0) return;
        e.preventDefault();
        selectAll();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, hasSelection, clear, selectAll]);

  return { selected, selectedIds, allSelected, someSelected, clear, replace, toggleAll, toggle, onRowChange };
}
