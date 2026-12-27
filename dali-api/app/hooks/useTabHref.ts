import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router";

type Value = string | null;

/**
 * Addresses for a page's own tabs, which live in one search param. `null` is the
 * tab the page opens on, and `drops` names params that belong to one tab only.
 * `openTab` goes to one from code, as a click on it would.
 */
export function useTabHref(key = "tab", drops: readonly string[] = []) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const dropped = drops.join(",");

  const tabHref = useCallback(
    (value: Value) => {
      const params = new URLSearchParams(search);
      for (const name of dropped.split(",")) params.delete(name);
      if (value === null) params.delete(key);
      else params.set(key, value);
      const query = params.toString();
      return query ? `${pathname}?${query}` : pathname;
    },
    [pathname, search, key, dropped],
  );
  const openTab = useCallback(
    (value: Value) => {
      const next = tabHref(value);
      if (next !== `${pathname}${search}`) void navigate(next, { preventScrollReset: true });
    },
    [tabHref, navigate, pathname, search],
  );
  return { tabHref, openTab };
}
