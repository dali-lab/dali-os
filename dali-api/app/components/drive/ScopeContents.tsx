import { SkeletonRows } from "~/components/ui/Skeleton";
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

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { EmptyFolderLine } from "~/components/drive/EmptyFolderLine";
import { ChevronDown, ChevronUp, Handshake } from "lucide-react";
import type { DriveItem } from "~/drive/lib/drive.server";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import { ContextMenu, Tooltip } from "~/components/ui/floating";
import { SHARED_SPACE_KEY } from "~/drive/lib/drive-spaces";
import { ProcessLinkPill } from "~/components/drive/ProcessLinkPill";
import { Truncated } from "~/components/ui/Truncated";
import { ItemTitle } from "./inline-rename";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { ModifiedCaption, RowTags, RowAudience } from "./ColumnView";
import { itemMenuItems, RowActionsMenu } from "./RowActionsMenu";
import { EmptyLine } from "./SearchResults";
import { useBeside } from "./beside";
import { formatSize, modifiedLabel, type SortKey, type SortDir } from "./browser-items";
import { spaceKindForScope, useSpacesLayout } from "./spaces/spaces-layout";
import { itemSecondLine, whoCanSeeLabel } from "~/drive/lib/space-ui";
import { useDriveText } from "./drive-text";
import { LIST_GRID, listColumn, SHARED_LIST_GRID, SPACES_LIST_GRID, GRID_CONTAINER, GRID_TILE, acceptsDrops, canDrag, dropData, useFileDropFolder, DROP_RING, GRID_LABEL } from "./drop-zone";
import { ItemGlyphTip } from "./item-icons";
import { cn } from "~/lib/cn";
import { ROWS_CLASS, ROWS_HEAD_CLASS } from "~/components/ui/Table";
import type { RowHandlers, RowActions } from "./row-types";

export function ScopeContents({
  scope,
  atScopeTop,
  listing,
  viewMode,
  sort,
  onToggleSort,
  selected,
  focusId,
  handlers,
  actions,
  onToggleFavorite,
  onTogglePartnerVisible,
  dragging,
  onClearType,
}: {
  scope: DriveTreeScope;
  /** The space's top level, where folders sit in a band above the files. */
  atScopeTop: boolean;
  listing: DriveItem[];
  viewMode: "list" | "grid";
  sort: { key: SortKey; dir: SortDir };
  onToggleSort: (key: SortKey) => void;
  selected: Set<string>;
  focusId: string | null;
  handlers: RowHandlers;
  actions: RowActions;
  onToggleFavorite?: (item: DriveItem) => void;
  onTogglePartnerVisible?: (item: DriveItem, next: boolean) => void;
  dragging: boolean;
  /** Set while a type filter narrows the listing. */
  onClearType?: () => void;
}) {
  const t = useDriveText();
  const isSharedSpace = scope.id === SHARED_SPACE_KEY;
  const spaces = useSpacesLayout();
  if (scope.loaded === false) return <SkeletonRows rows={3} lines={1} className="px-3" />;
  if (listing.length === 0) {
    const empty = onClearType ? (
      <NoResults title="Nothing of that type here" onClear={onClearType} />
    ) : isSharedSpace ? (
      <EmptyLine>Documents shared with you by name appear here.</EmptyLine>
    ) : (
      <EmptyState art="folder-upload" title="This folder is empty"><EmptyFolderLine /></EmptyState>
    );
    return spaces ? <div className={cn(ROWS_CLASS, "p-1.5")}>{empty}</div> : empty;
  }

  const bandFolders = atScopeTop && !spaces ? listing.filter((item) => item.type === "folder") : [];
  const files = atScopeTop && !spaces ? listing.filter((item) => item.type !== "folder") : listing;
  const band =
    bandFolders.length > 0 ? (
      <section aria-label="Folders" data-testid="drive-folder-band">
        <h3 className={`px-2 pb-1.5 pt-1 ${t.label} font-semibold text-muted-foreground`}>
          Folders
        </h3>
        <div data-grid-block className="flex gap-3 overflow-x-auto px-2 pb-3">
          {bandFolders.map((item) => (
            <FolderCard
              key={item.id}
              item={item}
              scopeId={scope.id}
              selected={selected.has(item.id)}
              focused={focusId === item.id}
              handlers={handlers}
              actions={actions}
              onToggleFavorite={onToggleFavorite}
              onTogglePartnerVisible={onTogglePartnerVisible}
            />
          ))}
        </div>
      </section>
    ) : null;
  const filesHeading =
    band && files.length > 0 ? (
      <h3 className={`px-2 pb-1 pt-1 ${t.label} font-semibold text-muted-foreground`}>Files</h3>
    ) : null;

  if (viewMode === "grid") {
    return (
      <div data-testid="drive-listing">
        {band}
        {filesHeading}
        {files.length > 0 && (
          <div className={GRID_CONTAINER} data-grid-block>
            {files.map((item) => (
              <GridTile
                key={item.id}
                item={item}
                scopeId={scope.id}
                selected={selected.has(item.id)}
                focused={focusId === item.id}
                handlers={handlers}
                actions={actions}
                onToggleFavorite={onToggleFavorite}
                onTogglePartnerVisible={onTogglePartnerVisible}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="@container" data-testid="drive-listing">
      {band}
      {filesHeading}
      {files.length > 0 && (
        <div className={spaces ? ROWS_CLASS : undefined}>
          {/* Column header (sortable) */}
          <div
            data-testid="drive-list-header"
            className={cn(
              "grid items-center",
              spaces || isSharedSpace ? "gap-3" : "gap-2.5",
              spaces ? cn(ROWS_HEAD_CLASS, "border-b border-border px-4") : "border-b border-border px-2.5 py-1.5 text-xs font-semibold text-muted-foreground",
              isSharedSpace ? SHARED_LIST_GRID : spaces ? SPACES_LIST_GRID : LIST_GRID,
            )}
          >
            <SortHeader label="Name" active={sort.key === "name"} dir={sort.dir} onClick={() => onToggleSort("name")} testid="drive-sort-name" />
            {spaces && <span className="hidden @2xl:inline">Type</span>}
            {isSharedSpace && (
              <SortHeader label="Shared by" active={sort.key === "shared"} dir={sort.dir} onClick={() => onToggleSort("shared")} testid="drive-sort-shared" className="hidden @2xl:inline-flex" />
            )}
            {spaces && !isSharedSpace && <span className="hidden @2xl:inline">Owner</span>}
            {spaces && !isSharedSpace && <span className="hidden @2xl:inline">Who can see it</span>}
            <SortHeader label="Modified" active={sort.key === "modified"} dir={sort.dir} onClick={() => onToggleSort("modified")} testid="drive-sort-modified" className={listColumn(spaces, isSharedSpace).inlineFlex} />
            {!spaces && <SortHeader label="Size" active={sort.key === "size"} dir={sort.dir} onClick={() => onToggleSort("size")} align="right" testid="drive-sort-size" className={listColumn(spaces, isSharedSpace).inlineFlex} />}
            <span aria-hidden="true" />
          </div>
          <div className="flex flex-col divide-y divide-border">
            {files.map((item) => (
              <ListRow
                key={item.id}
                item={item}
                scopeId={scope.id}
                selected={selected.has(item.id)}
                focused={focusId === item.id}
                handlers={handlers}
                actions={actions}
                onToggleFavorite={onToggleFavorite}
                onTogglePartnerVisible={onTogglePartnerVisible}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function SortHeader({
  label,
  active,
  dir,
  onClick,
  align = "left",
  testid,
  className = "inline-flex",
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
  align?: "left" | "right";
  testid: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testid}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`${className} items-center gap-1 hover:text-foreground ${align === "right" ? "justify-end" : ""} ${active ? "text-foreground" : ""}`}
    >
      {label}
      {active && (dir === "asc" ? <ChevronUp className="size-icon-sm" /> : <ChevronDown className="size-icon-sm" />)}
    </button>
  );
}

export function ListRow({
  item,
  scopeId,
  selected,
  focused,
  handlers,
  actions,
  onToggleFavorite,
  onTogglePartnerVisible,
}: {
  item: DriveItem;
  scopeId: string;
  selected: boolean;
  /** The keyboard is on this row. */
  focused: boolean;
  handlers: RowHandlers;
  actions: RowActions;
  onToggleFavorite?: (item: DriveItem) => void;
  onTogglePartnerVisible?: (item: DriveItem, next: boolean) => void;
}) {
  const t = useDriveText();
  const drag = useDraggable({
    id: `${scopeId}::${item.id}`,
    data: { item, scopeId },
    disabled: !canDrag(item),
  });
  const drop = useDroppable({
    id: `${scopeId}::drop::${item.id}`,
    data: dropData(item, scopeId),
    disabled: !acceptsDrops(item),
  });
  const fileDrop = useFileDropFolder(item);
  const besideActive = useBeside(item).active;
  const spaces = useSpacesLayout();
  function setRefs(node: HTMLDivElement | null) {
    drag.setNodeRef(node);
    if (acceptsDrops(item)) drop.setNodeRef(node);
  }
  const who = spaces
    ? whoCanSeeLabel(item.type === "file" || item.type === "doc" || item.type === "folder" || item.type === "form" ? item.audience : undefined, spaceKindForScope(scopeId), {
        partnerVisible: (item as { partnerVisible?: boolean | null }).partnerVisible,
      })
    : null;

  const kind = itemSecondLine(item, formatSize, spaceKindForScope(scopeId));

  const titleCluster = (
    <>
      <ItemTitle item={item} className={spaces ? "font-medium text-foreground" : "text-foreground"} />
      <RowTags item={item} actions={actions} />
      {!spaces && <RowAudience item={item} actions={actions} />}
      {item.linkedProcess && <ProcessLinkPill label={item.linkedProcess.label} href={item.linkedProcess.href} />}
      {(item.type === "doc" || item.type === "file") && (item as { partnerVisible?: boolean | null }).partnerVisible && (
        <Tooltip content="Shared with partner">
          <span className="flex items-center text-accent-teal shrink-0">
            <Handshake className="size-icon-sm" />
          </span>
        </Tooltip>
      )}
    </>
  );

  const row = (
    <div
      ref={setRefs}
      {...drag.attributes}
      {...drag.listeners}
      {...fileDrop.attrs}
      data-testid={`drive-item-${item.type}-${item.id}`}
      data-item-id={item.id}
      onClick={(e) => handlers.onClick(item.id, e)}
      onDoubleClick={(e) => handlers.onDoubleClick(item.id, e)}
      data-selected={selected}
      onContextMenu={() => handlers.onContext(item.id)}
      className={`group grid items-center touch-manipulation ${scopeId === SHARED_SPACE_KEY ? SHARED_LIST_GRID : spaces ? SPACES_LIST_GRID : LIST_GRID} ${spaces ? "min-h-[44px] gap-3 px-4 py-1.5" : `${t.itemRow} rounded-lg`} ${t.row} cursor-default select-none ${
        drag.isDragging ? "opacity-40" : ""
      } ${
        (drop.isOver && acceptsDrops(item)) || fileDrop.over
          ? DROP_RING
          : selected
            ? "bg-muted"
            : besideActive
              ? "bg-os-accent-ink/10"
              : focused
                ? "bg-os-hover"
                : "hover:bg-os-hover"
      }`}
    >
      <span className={`flex items-center min-w-0 ${spaces ? "gap-3" : "gap-2"}`}>
        <ItemGlyphTip item={item} scopeId={scopeId} />
        {spaces ? (
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-2 min-w-0">{titleCluster}</span>
            <span data-testid="drive-item-second-line" className={`${t.meta} truncate text-muted-foreground @2xl:hidden`}>
              {[kind, who && who.text.charAt(0).toLowerCase() + who.text.slice(1), modifiedLabel(item.updatedAt)].filter(Boolean).join(", ")}
            </span>
          </span>
        ) : (
          titleCluster
        )}
      </span>
      {spaces && (
        <span data-testid="drive-item-kind" className="hidden truncate text-muted-foreground @2xl:block">
          {kind}
        </span>
      )}
      {scopeId === SHARED_SPACE_KEY && (
        <span className={`hidden @2xl:block ${t.meta} text-muted-foreground truncate`}>
          {item.type === "doc" || item.type === "file" ? (item.sharedBy?.name ?? "Unknown") : ""}
        </span>
      )}
      {spaces && scopeId !== SHARED_SPACE_KEY && <span data-testid="drive-item-owner" className="hidden truncate text-muted-foreground @2xl:block">{item.ownerName ?? ""}</span>}
      {who && scopeId !== SHARED_SPACE_KEY && (
        <span
          data-testid="drive-item-who"
          className={`hidden truncate @2xl:block ${who.limited ? "text-os-amber" : "text-muted-foreground"}`}
        >
          {who.text}
        </span>
      )}
      <span className={`${listColumn(spaces, scopeId === SHARED_SPACE_KEY).block} ${spaces ? "" : t.meta} text-muted-foreground tabular-nums truncate`}>{modifiedLabel(item.updatedAt)}</span>
      {!spaces && <span className={`${listColumn(spaces, scopeId === SHARED_SPACE_KEY).block} ${t.meta} text-muted-foreground tabular-nums text-right`}>{formatSize(item.sizeBytes)}</span>}
      <span className="flex items-center justify-end">
        <RowActionsMenu
          item={item}
          actions={actions}
          onOpen={() => handlers.onOpen(item.id)}
          onToggleFavorite={onToggleFavorite}
          onTogglePartnerVisible={onTogglePartnerVisible}
        />
      </span>
    </div>
  );

  return (
    <ContextMenu
      items={itemMenuItems(item, actions, () => handlers.onOpen(item.id), onToggleFavorite, onTogglePartnerVisible)}
      ariaLabel="Item actions"
    >
      {row}
    </ContextMenu>
  );
}

export function GridTile({
  item,
  scopeId,
  selected,
  focused,
  handlers,
  actions,
  onToggleFavorite,
  onTogglePartnerVisible,
}: {
  item: DriveItem;
  scopeId: string;
  selected: boolean;
  /** The keyboard is on this tile. */
  focused: boolean;
  handlers: RowHandlers;
  actions: RowActions;
  onToggleFavorite?: (item: DriveItem) => void;
  onTogglePartnerVisible?: (item: DriveItem, next: boolean) => void;
}) {
  const t = useDriveText();
  const drag = useDraggable({
    id: `${scopeId}::${item.id}`,
    data: { item, scopeId },
    disabled: !canDrag(item),
  });
  const drop = useDroppable({
    id: `${scopeId}::drop::${item.id}`,
    data: dropData(item, scopeId),
    disabled: !acceptsDrops(item),
  });
  const fileDrop = useFileDropFolder(item);
  function setRefs(node: HTMLDivElement | null) {
    drag.setNodeRef(node);
    if (acceptsDrops(item)) drop.setNodeRef(node);
  }

  const tile = (
    <div
      ref={setRefs}
      {...drag.attributes}
      {...drag.listeners}
      {...fileDrop.attrs}
      data-testid={`drive-item-${item.type}-${item.id}`}
      data-item-id={item.id}
      onClick={(e) => handlers.onClick(item.id, e)}
      onDoubleClick={(e) => handlers.onDoubleClick(item.id, e)}
      data-selected={selected}
      onContextMenu={() => handlers.onContext(item.id)}
      className={`${GRID_TILE} touch-manipulation ${
        drag.isDragging ? "opacity-40" : ""
      } ${
        (drop.isOver && acceptsDrops(item)) || fileDrop.over
          ? DROP_RING
          : selected
            ? "bg-muted/40"
            : focused
              ? "bg-os-hover"
              : "hover:bg-os-hover"
      }`}
    >
      <div className="absolute right-1 top-1 flex items-center">
        <RowActionsMenu
          item={item}
          actions={actions}
          onOpen={() => handlers.onOpen(item.id)}
          onToggleFavorite={onToggleFavorite}
          onTogglePartnerVisible={onTogglePartnerVisible}
        />
      </div>
      {/* Partner-visible badge: positioned top-left so it doesn't conflict
          with the actions/star buttons on the right. */}
      {(item.type === "doc" || item.type === "file") &&
        (item as { partnerVisible?: boolean | null }).partnerVisible && (
          <Tooltip content="Shared with partner">
            <span className="absolute left-6 top-1.5 flex items-center text-accent-teal">
              <Handshake className="size-icon-sm" />
            </span>
          </Tooltip>
        )}
      <ItemGlyphTip item={item} scopeId={scopeId} size="xl" />
      <ItemTitle item={item}>
        <Truncated
          text={item.title || "Untitled"}
          className={`${GRID_LABEL} ${
            selected ? "bg-os-accent text-os-on-accent" : "text-foreground"
          }`}
        />
      </ItemTitle>
      <ModifiedCaption item={item} />
<RowTags item={item} actions={actions} />
      <RowAudience item={item} actions={actions} />
      {/* Signal ②: process linkage pill. Centered below the title. */}
      {item.linkedProcess && (
        <ProcessLinkPill label={item.linkedProcess.label} href={item.linkedProcess.href} />
      )}
    </div>
  );

  return (
    <ContextMenu
      items={itemMenuItems(item, actions, () => handlers.onOpen(item.id), onToggleFavorite, onTogglePartnerVisible)}
      ariaLabel="Item actions"
    >
      {tile}
    </ContextMenu>
  );
}

export function FolderCard({
  item,
  scopeId,
  selected,
  focused,
  handlers,
  actions,
  onToggleFavorite,
  onTogglePartnerVisible,
}: {
  item: DriveItem;
  scopeId: string;
  selected: boolean;
  /** The keyboard is on this card. */
  focused: boolean;
  handlers: RowHandlers;
  actions: RowActions;
  onToggleFavorite?: (item: DriveItem) => void;
  onTogglePartnerVisible?: (item: DriveItem, next: boolean) => void;
}) {
  const t = useDriveText();
  const spaces = useSpacesLayout();
  const drag = useDraggable({ id: `${scopeId}::${item.id}`, data: { item, scopeId }, disabled: !canDrag(item) });
  const drop = useDroppable({
    id: `${scopeId}::drop::${item.id}`,
    data: { destFolderId: item.id, destScopeId: scopeId },
    disabled: !acceptsDrops(item),
  });
  const fileDrop = useFileDropFolder(item);
  function setRefs(node: HTMLDivElement | null) {
    drag.setNodeRef(node);
    if (acceptsDrops(item)) drop.setNodeRef(node);
  }

  const card = (
    <div
      ref={setRefs}
      {...drag.attributes}
      {...drag.listeners}
      {...fileDrop.attrs}
      data-testid={`drive-item-${item.type}-${item.id}`}
      data-item-id={item.id}
      onClick={(e) => handlers.onClick(item.id, e)}
      onDoubleClick={(e) => handlers.onDoubleClick(item.id, e)}
      data-selected={selected}
      onContextMenu={() => handlers.onContext(item.id)}
      className={`group relative flex w-48 shrink-0 flex-col gap-3 rounded-os-card p-3 touch-manipulation cursor-default select-none transition-colors ${spaces ? "border border-border bg-card" : "border border-border"} ${
        drag.isDragging ? "opacity-40" : ""
      } ${
        drop.isOver || fileDrop.over
          ? DROP_RING
          : selected
            ? "bg-muted"
            : focused
              ? "bg-os-hover"
              : spaces
                ? "hover:bg-os-hover/40"
                : "bg-card hover:bg-os-card-hover"
      }`}
    >
      <div className="absolute right-1.5 top-1.5 flex items-center">
        <RowActionsMenu
          item={item}
          actions={actions}
          onOpen={() => handlers.onOpen(item.id)}
          onToggleFavorite={onToggleFavorite}
          onTogglePartnerVisible={onTogglePartnerVisible}
        />
      </div>
      <ItemGlyphTip item={item} scopeId={scopeId} size="lg" />
      <div className="flex min-w-0 flex-col gap-1">
        <ItemTitle item={item} className={`${t.row} text-foreground`} />
        <span className="flex items-center gap-2">
          <ModifiedCaption item={item} />
<RowTags item={item} actions={actions} />
          <RowAudience item={item} actions={actions} />
        </span>
      </div>
    </div>
  );

  return (
    <ContextMenu
      items={itemMenuItems(item, actions, () => handlers.onOpen(item.id), onToggleFavorite, onTogglePartnerVisible)}
      ariaLabel="Item actions"
    >
      {card}
    </ContextMenu>
  );
}

// ── Search results ───────────────────────────────────────────────────────────
