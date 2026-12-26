import { useSyncExternalStore } from "react";
import { locateFolder, locationOf, type LocatableScope } from "~/components/drive/location";
import { itemTrail } from "~/components/notebooks/note-trail";

const PLACE_LABELS: Record<string, string> = { past: "Past", trash: "Trash" };

let published: LocatableScope[] | null = null;
const listeners = new Set<() => void>();

/** The browser's loaded drives, so the page bar can name a drive opened after the first load. */
export function publishDriveScopes(next: LocatableScope[] | null) {
  if (published === next) return;
  published = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePublishedDriveScopes() {
  return useSyncExternalStore(subscribe, () => published, () => null);
}

export function driveShellTrail(loaderScopes: LocatableScope[] | undefined, params: URLSearchParams) {
  const scopes = published ?? loaderScopes;
  const scopeId = params.get("scope");
  if (scopeId && PLACE_LABELS[scopeId]) return [{ label: "Drive", to: "/drive" }, { label: PLACE_LABELS[scopeId] }];
  if (!scopes || !scopeId) return null;
  const folderId = params.get("folder");
  const scope = scopes.find((s) => s.id === scopeId);
  const location = (folderId ? locateFolder(scopes, folderId) : null) ?? (scope ? locationOf(scope, null) : null);
  return location ? [{ label: "Drive", to: "/drive" }, ...itemTrail(location, "").slice(0, -1)] : null;
}
