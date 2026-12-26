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

import { type ReactNode } from "react";
import { cn } from "~/lib/cn";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { ROWS_CLASS, ROWS_HEAD_CLASS } from "~/components/ui/Table";
import { useSpacesLayout } from "./spaces/spaces-layout";
import type { DriveItem } from "~/drive/lib/drive.server";
import { ContextMenu } from "~/components/ui/floating";
import { ProcessLinkPill } from "~/components/drive/ProcessLinkPill";
import { ItemTitle } from "./inline-rename";
import { LocationLink } from "~/components/drive/LocationLink";
import { RowTags } from "./ColumnView";
import { itemMenuItems, RowActionsMenu } from "./RowActionsMenu";
import { modifiedLabel, type SearchHit } from "./browser-items";
import { useDriveText } from "./drive-text";
import { FLAT_LIST_GRID } from "./drop-zone";
import { ItemGlyphTip } from "./item-icons";
import type { RowHandlers, RowActions } from "./row-types";

export function SearchResults({
  hits,
  selected,
  focusId,
  handlers,
  onOpenLocation,
  getScopeActions,
  onToggleFavorite,
  onClear,
}: {
  hits: SearchHit[];
  selected: Set<string>;
  focusId: string | null;
  handlers: RowHandlers;
  onOpenLocation: (scopeId: string, folderId: string | null) => void;
  getScopeActions: (scopeId: string) => RowActions;
  onToggleFavorite?: (item: DriveItem) => void;
  onClear?: () => void;
}) {
  const t = useDriveText();
  const spaces = useSpacesLayout();
  if (hits.length === 0) return <NoResults title="No files match" onClear={onClear} />;
  return (
    <div className={cn("@container", spaces ? ROWS_CLASS : "p-1")} data-testid="drive-search-results">
      <div
        className={cn("grid items-center border-b border-border", spaces ? cn(ROWS_HEAD_CLASS, "gap-3 px-4") : "gap-2.5 px-2.5 py-1.5 text-xs font-semibold text-muted-foreground", FLAT_LIST_GRID)}
      >
        <span>Name</span>
        <span className="hidden @2xl:inline">Location</span>
        <span className="hidden @2xl:inline">Modified</span>
        <span aria-hidden="true" />
      </div>
      <div className="flex flex-col divide-y divide-border">
        {hits.map((hit) => (
          <ContextMenu
            key={`${hit.scope.id}:${hit.item.id}`}
            items={itemMenuItems(
              hit.item,
              getScopeActions(hit.scope.id),
              () => handlers.onOpen(hit.item.id),
              onToggleFavorite,
            )}
            ariaLabel="Item actions"
          >
            <div
              data-testid={`drive-search-hit-${hit.item.id}`}
              data-item-id={hit.item.id}
              onClick={(e) => handlers.onClick(hit.item.id, e)}
              onDoubleClick={(e) => handlers.onDoubleClick(hit.item.id, e)}
              data-selected={selected.has(hit.item.id)}
              onContextMenu={() => handlers.onContext(hit.item.id)}
              className={`group grid items-center ${FLAT_LIST_GRID} ${spaces ? "min-h-[44px] gap-3 px-4 py-1.5" : `${t.itemRow} rounded-md`} ${t.row} cursor-default select-none ${
                selected.has(hit.item.id)
                  ? "bg-muted"
                  : focusId === hit.item.id
                    ? "bg-os-hover"
                    : "hover:bg-os-hover"
              }`}
            >
              <span className="flex min-w-0 flex-col">
              <span className="flex min-w-0 items-center gap-2">
                <ItemGlyphTip item={hit.item} />
                <ItemTitle item={hit.item} className="text-foreground" />
<RowTags item={hit.item} actions={getScopeActions(hit.scope.id)} />
                {/* Signal ②: process linkage pill in search results. */}
                {hit.item.linkedProcess && (
                  <ProcessLinkPill label={hit.item.linkedProcess.label} href={hit.item.linkedProcess.href} />
                )}
              </span>
              {hit.snippet && (
                <span data-testid="drive-search-snippet" className={`truncate pl-7 ${t.meta} text-muted-foreground`}>
                  {hit.snippet}
                </span>
              )}
              </span>
              <span className="hidden @2xl:contents">
                <LocationLink location={hit.location} onNavigate={onOpenLocation} />
              </span>
              <span className={`hidden @2xl:block ${t.meta} text-muted-foreground tabular-nums truncate`}>
                {modifiedLabel(hit.item.updatedAt)}
              </span>
              <span className="flex items-center justify-end">
                <RowActionsMenu
                  item={hit.item}
                  actions={getScopeActions(hit.scope.id)}
                  onOpen={() => handlers.onOpen(hit.item.id)}
                  onToggleFavorite={onToggleFavorite}
                />
              </span>
            </div>
          </ContextMenu>
        ))}
      </div>
    </div>
  );
}

export function EmptyLine({ children }: { children: ReactNode }) {
  const t = useDriveText();
  return <p className={`px-3 py-8 text-center ${t.row} text-muted-foreground`}>{children}</p>;
}
