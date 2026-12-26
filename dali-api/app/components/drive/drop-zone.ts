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

import { createContext, useContext } from "react";
import type { DriveItem } from "~/drive/lib/drive.server";
import { canDo } from "~/drive/lib/item-can";


/** Give the keyboard to the pane a row sits in, so arrows and shortcuts work without a second click. */
export function focusPane(el: Element) {
  el.closest<HTMLElement>("[data-drive-pane]")?.focus({ preventScroll: true });
}

/** The plain listing's columns take about 18rem, so it shows them from @lg; the wider layouts wait for @2xl. */
export const LIST_GRID =
  "grid-cols-[minmax(0,1fr)_2.75rem] @lg:grid-cols-[minmax(0,1fr)_9rem_5rem_3.75rem] @lg:touch:grid-cols-[minmax(0,1fr)_9rem_5rem_5.5rem]";

const LIST_COLUMN = { block: "hidden @lg:block", inlineFlex: "hidden @lg:inline-flex" } as const;
const WIDE_LIST_COLUMN = { block: "hidden @2xl:block", inlineFlex: "hidden @2xl:inline-flex" } as const;

/** Classes for a listing's Modified and Size columns, shown at the same width as its grid's columns. */
export function listColumn(spaces: boolean, shared: boolean) {
  return spaces || shared ? WIDE_LIST_COLUMN : LIST_COLUMN;
}

/** Flat listings (search, tag and type results) trade Size for where the item lives. */
export const FLAT_LIST_GRID =
  "grid-cols-[minmax(0,1fr)_2.75rem] @2xl:grid-cols-[minmax(0,1fr)_minmax(0,16rem)_8rem_3.75rem] @2xl:touch:grid-cols-[minmax(0,1fr)_minmax(0,16rem)_8rem_5.5rem]";

/** The spaces layout trades Size for what each item is, who owns it and who can see it. */
export const SPACES_LIST_GRID =
  "grid-cols-[minmax(0,1fr)_2.75rem] @2xl:grid-cols-[minmax(0,1fr)_7rem_7.5rem_9.5rem_7.5rem_3.75rem] @2xl:touch:grid-cols-[minmax(0,1fr)_7rem_7.5rem_9.5rem_7.5rem_5.5rem]";

export const SHARED_LIST_GRID =
  "grid-cols-[minmax(0,1fr)_2.75rem] @2xl:grid-cols-[minmax(0,1fr)_7rem_9rem_7.5rem_3.75rem] @2xl:touch:grid-cols-[minmax(0,1fr)_7rem_9rem_7.5rem_5.5rem]";

/** Icon-view geometry, shared by the drive tiles and the item tiles. Fixed cell
 *  width (not `1fr`) so a sparse row doesn't stretch one tile across the pane —
 *  Finder-style: the icon is the object, the caption sits under it. */
export const GRID_CONTAINER =
  "grid grid-cols-[repeat(auto-fill,minmax(5.75rem,5.75rem))] justify-start gap-x-2 gap-y-3 px-3 py-3";

export const GRID_TILE =
  "group relative flex flex-col items-center gap-1 rounded-lg px-0.5 py-2 text-center cursor-default select-none";

export function isNotebookItem(item: DriveItem): boolean {
  return item.type === "doc" && !!item.isNotebook;
}

export function isPlainDocument(item: DriveItem): boolean {
  return item.type === "doc" && !item.isNotebook && !item.isWhiteboard && !item.isSlides;
}

export function acceptsDrops(item: DriveItem): boolean {
  return (item.type === "folder" || isNotebookItem(item)) && canDo(item, "edit");
}

/** A row can be dragged when the viewer may move it. */
export function canDrag(item: DriveItem): boolean {
  return canDo(item, "organize");
}

export function dropData(item: DriveItem, scopeId: string | null) {
  const destScopeId = scopeId ?? undefined;
  return isNotebookItem(item)
    ? { destNotebookId: item.id, destScopeId }
    : { destFolderId: item.id, destScopeId };
}

/** Where a drop of OS files lands when it is not on the current folder: the folder under the pointer. */
export type FileDropOptions = { folderId?: string; skippedFolders?: number };

export const FILE_DROP_ATTR = "data-file-drop-folder";

/** The folder row or tile under a drag event's target, if any. */
export function fileDropFolderAt(e: React.DragEvent): string | null {
  const el = e.target instanceof Element ? e.target.closest(`[${FILE_DROP_ATTR}]`) : null;
  return el?.getAttribute(FILE_DROP_ATTR) ?? null;
}

/** The folder a dragged OS file is hovering, so its row or tile can light up. */
export const FileDropContext = createContext<string | null>(null);

/** Marks a folder as an upload target for dropped OS files and says whether a file drag is on it now. */
export function useFileDropFolder(item: DriveItem) {
  const over = useContext(FileDropContext) === item.id;
  const attrs = item.type === "folder" ? { [FILE_DROP_ATTR]: item.id } : {};
  return { over, attrs };
}

/** What a row, tile, card or crumb looks like while a dragged item hovers it as a drop target; one look in every view. */
export const DROP_RING = "bg-os-accent-ink/10 ring-2 ring-inset ring-os-accent-ink";

export const DROP_OVERLAY =
  "pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-os-card border-2 border-dashed border-os-accent-ink bg-os-accent-ink/10";

/** Caption under a grid icon — always smaller than the artwork, even under os. */
export const GRID_LABEL = "max-w-full truncate rounded-md px-1.5 py-0.5 text-xs font-medium";

// ── Miller column types ──────────────────────────────────────────────────────
