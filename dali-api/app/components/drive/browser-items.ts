// DriveBrowser — the unified Drive's browser, in three views over one model.
//
// VIEWS: Miller columns (the default, Finder-style), list and grid. Search
//   results are a flat list. All of them share one interaction model: a plain
//   click selects, cmd/ctrl-click toggles, shift-click extends, a rubber-band
//   drag selects, a double-click opens (a folder is entered), and one keyboard
//   handler drives every view.
//
// Also here: type filter, search, drag-and-drop internal move, drag-to-upload,
//   favorites, rename, move, delete, bulk actions, context menu, breadcrumb, sort.

import type { DriveItem } from "~/drive/lib/drive.server";
import { listedUnderFilter, matchesTypeFilter, type DriveTypeFilter } from "~/components/drive/type-filter";
import { categorize } from "~/lib/file-type";
import { relativeTime } from "~/lib/relative-time";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import { isVirtualSpace } from "~/drive/lib/drive-spaces";
import { locationOf, type ItemLocation } from "~/components/drive/location";
import type { DriveBrowserProps } from "./DriveBrowser";

export type SortKey = "name" | "modified" | "size" | "shared";

export type SortDir = "asc" | "desc";

export type ViewMode = "columns" | "list" | "grid";

export function restoredViewMode(saved: string | null, narrow: boolean, listFirst = false): ViewMode {
  if (listFirst) return saved === "grid" ? "grid" : "list";
  if (saved === "columns" || saved === "list" || saved === "grid") return saved;
  return narrow ? "list" : "columns";
}

/** Where the browser is pointed: a drive, and a folder inside it. */
export type DriveLocation = { scopeId: string | null; folderId: string | null };

export function childrenAt(items: DriveItem[], folderId: string | null): DriveItem[] {
  return items.filter((it) => it.parentFolderId === folderId);
}

export function listingAt(
  items: DriveItem[],
  folderId: string | null,
  filter: DriveTypeFilter,
  sort: { key: SortKey; dir: SortDir },
): DriveItem[] {
  const kids = childrenAt(items, folderId).filter((it) => listedUnderFilter(it, filter));
  return sortItems(kids, sort.key, sort.dir);
}

export function modifiedLabel(updatedAt: Date | string): string {
  const t = new Date(updatedAt).getTime();
  return t > 0 ? relativeTime(new Date(t).toISOString()) : "";
}

export function kindLabel(item: DriveItem): string {
  switch (item.type) {
    case "folder":
      return "Folder";
    case "doc":
      return item.isNotebook ? `Notebook · ${item.tabCount ?? 0} ${item.tabCount === 1 ? "tab" : "tabs"}` : "Document";
    case "file":
      return "File";
    case "form":
      return "Form";
    case "rubric":
      return "Rubric";
    default:
      return "Agreement";
  }
}

/** Quick Look shows uploaded images and PDFs, judged by the stored content type and not the title. */
export function isPreviewable(item: DriveItem): boolean {
  if (item.type !== "file") return false;
  const kind = categorize({ fileName: "", contentType: item.contentType });
  return kind === "image" || kind === "pdf";
}

export function formatSize(bytes?: number | null): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

export function ms(d: Date): number {
  return new Date(d as unknown as string).getTime();
}

export function sharedAtMs(item: DriveItem): number {
  return item.type === "doc" && item.sharedAt ? ms(item.sharedAt) : 0;
}

// Folders always group first; sort within each group by the chosen key.
export function sortItems(items: DriveItem[], key: SortKey, dir: SortDir): DriveItem[] {
  const cmp = (a: DriveItem, b: DriveItem) => {
    let r = 0;
    if (key === "name") r = (a.title || "").localeCompare(b.title || "");
    else if (key === "modified") r = ms(a.updatedAt) - ms(b.updatedAt);
    else if (key === "shared") r = sharedAtMs(a) - sharedAtMs(b);
    else r = (a.sizeBytes ?? 0) - (b.sizeBytes ?? 0);
    if (r === 0) r = (a.title || "").localeCompare(b.title || "");
    return dir === "asc" ? r : -r;
  };
  const folders = items.filter((i) => i.type === "folder").sort(cmp);
  const rest = items.filter((i) => i.type !== "folder").sort(cmp);
  return [...folders, ...rest];
}

export type SearchHit = { scope: DriveTreeScope; item: DriveItem; path: string; location: ItemLocation; snippet?: string };

/** The drive an item belongs to, found once per id: a real drive wins over the Favorites and Shared with me spaces, which only list copies. */
export function homeScopes(scopes: DriveTreeScope[]): Map<string, { scope: DriveTreeScope; item: DriveItem }> {
  const home = new Map<string, { scope: DriveTreeScope; item: DriveItem }>();
  for (const virtual of [false, true]) {
    for (const scope of scopes) {
      if (isVirtualSpace(scope.id) !== virtual) continue;
      for (const item of scope.items) if (!home.has(item.id)) home.set(item.id, { scope, item });
    }
  }
  return home;
}

/** Notebook tabs are pages inside a notebook, and project and course rows are drawn by the app: neither is something to find. */
function searchable(item: DriveItem, home: Map<string, { item: DriveItem }>): boolean {
  if (item.type === "folder" && item.system) return false;
  const parent = item.parentFolderId ? home.get(item.parentFolderId)?.item : undefined;
  return !(parent && parent.type === "doc" && parent.isNotebook);
}

/** 0 is a title equal to the query, then a title that starts with it, then a word that does, then any substring. */
export function titleMatchRank(title: string, needle: string): number {
  const t = title.toLowerCase();
  if (t === needle) return 0;
  if (t.startsWith(needle)) return 1;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(t) ? 2 : 3;
}

function hitFor(scope: DriveTreeScope, item: DriveItem, snippet?: string): SearchHit {
  const location = locationOf(scope, item.parentFolderId);
  return { scope, item, path: location.path, location, ...(snippet ? { snippet } : {}) };
}

export function searchAll(
  scopes: DriveTreeScope[],
  q: string,
  typeFilter: DriveBrowserProps["typeFilter"],
  tagFilter?: (item: DriveItem) => boolean,
): SearchHit[] {
  const needle = q.trim().toLowerCase();
  // Tags alone are a valid query: "everything tagged X, anywhere in the Drive"
  // is the thing the old documents hub could answer and the tree can't.
  if (!needle && !tagFilter) return [];
  const home = homeScopes(scopes);
  const ranked: Array<{ hit: SearchHit; rank: number }> = [];
  for (const { scope, item } of home.values()) {
    if (!searchable(item, home) || !matchesTypeFilter(item, typeFilter)) continue;
    const title = item.title || "";
    if (needle && !title.toLowerCase().includes(needle)) continue;
    if (tagFilter && !tagFilter(item)) continue;
    ranked.push({ hit: hitFor(scope, item), rank: needle ? titleMatchRank(title, needle) : 0 });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank || ms(b.hit.item.updatedAt) - ms(a.hit.item.updatedAt) || (a.hit.item.title || "").localeCompare(b.hit.item.title || ""))
    .map((r) => r.hit);
}

export type ContentHit = { id: string; snippet: string; scopeId?: string };

/** Body matches from the server index, after the title matches: only items already in the loaded drives, once each, each with its snippet. */
export function withContentHits(
  titleHits: SearchHit[],
  contentHits: ContentHit[],
  scopes: DriveTreeScope[],
  typeFilter: DriveBrowserProps["typeFilter"],
  tagFilter?: (item: DriveItem) => boolean,
): SearchHit[] {
  if (contentHits.length === 0) return titleHits;
  const home = homeScopes(scopes);
  const seen = new Set(titleHits.map((h) => h.item.id));
  const extra: SearchHit[] = [];
  for (const { id, snippet } of contentHits) {
    const entry = home.get(id);
    if (!entry || seen.has(id) || !searchable(entry.item, home)) continue;
    if (!matchesTypeFilter(entry.item, typeFilter) || (tagFilter && !tagFilter(entry.item))) continue;
    seen.add(id);
    extra.push(hitFor(entry.scope, entry.item, snippet));
  }
  return [...titleHits, ...extra];
}

export function folderDescendants(items: DriveItem[], folderId: string): Set<string> {
  const childMap = new Map<string, string[]>();
  for (const it of items) {
    if (it.type !== "folder") continue;
    const p = it.parentFolderId ?? "_root_";
    const list = childMap.get(p);
    if (list) list.push(it.id);
    else childMap.set(p, [it.id]);
  }
  const out = new Set([folderId]);
  const queue = [folderId];
  while (queue.length) {
    const cur = queue.pop()!;
    for (const c of childMap.get(cur) ?? []) if (!out.has(c)) (out.add(c), queue.push(c));
  }
  return out;
}

// ── Icons ────────────────────────────────────────────────────────────────────
