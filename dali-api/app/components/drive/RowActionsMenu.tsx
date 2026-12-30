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
import { Copy, Handshake, MoreHorizontal, Pencil, Trash2, Download, FolderInput, FolderSearch, Star, FolderOpen, Share2, SlidersHorizontal } from "lucide-react";
import type { DriveItem } from "~/drive/lib/drive.server";
import { Menu, Tooltip } from "~/components/ui/floating";
import { iconButtonClass } from "~/components/ui/IconButton";
import { entryDisabledReason, menuEntries, type MenuEntry } from "~/components/drive/item-menu";
import { isPageFolder } from "~/components/drive/receiver-options";
import { OpenBesideButton, OpenBesideMenuItem, ROW_ACTION_REVEAL } from "./beside";
import type { RowActions } from "./row-types";

// Menu.Item nodes shared by the row "⋯" dropdown and the right-click menu.
export function itemMenuItems(
  item: DriveItem,
  actions: RowActions,
  onOpen: () => void,
  onToggleFavorite?: (item: DriveItem) => void,
  onTogglePartnerVisible?: (item: DriveItem, next: boolean) => void,
): ReactNode {
  const entries = menuEntries(item, {
    share: !!actions.onShare,
    favorite: !!onToggleFavorite,
    partner: !!onTogglePartnerVisible,
    readOnly: !!actions.readOnly,
    copy: !!actions.onRequestCopy,
  });
  const has = (entry: MenuEntry) => entries.includes(entry);
  const canRename = has("rename");
  const canMove = has("move");
  const canCopy = has("copy");
  const canDelete = has("delete");
  const canFavorite = has("favorite");
  const canShare = has("share");
  const canTogglePartner = has("partner");
  // Partner visibility toggle: applies to docs and files in project-scoped Drive.
  // partnerVisible lives on the doc/file variant — access it via cast to avoid
  // widening the union type unnecessarily.
  const itemPartnerVisible = (item as { partnerVisible?: boolean | null }).partnerVisible ?? false;
  const guarded = (entry: MenuEntry, node: ReactNode) => {
    const reason = entryDisabledReason(item, entry);
    return reason ? (
      <Tooltip content={reason} placement="left">
        <span className="block">{node}</span>
      </Tooltip>
    ) : (
      node
    );
  };
  const off = (entry: MenuEntry) => entryDisabledReason(item, entry) !== null;
  if (entries.length === 1 && canDelete) {
    return guarded(
      "delete",
      <Menu.Item icon={<Trash2 className="size-icon-sm" />} destructive disabled={off("delete")} onSelect={() => actions.onDelete(item)}>
        Delete
      </Menu.Item>,
    );
  }
  return (
    <>
      <Menu.Item icon={<FolderOpen className="size-icon-sm" />} onSelect={onOpen}>
        Open
      </Menu.Item>
      <OpenBesideMenuItem item={item} />
      {has("download") && actions.onDownload && (
        <Menu.Item icon={<Download className="size-icon-sm" />} onSelect={() => actions.onDownload!(item)}>
          Download
        </Menu.Item>
      )}
      {canFavorite && onToggleFavorite && (
        <Menu.Item
          icon={<Star className={`size-icon-sm ${item.favorited ? "fill-current text-os-accent-ink" : ""}`} />}
          onSelect={() => onToggleFavorite(item)}
        >
          {item.favorited ? "Remove from favorites" : "Add to favorites"}
        </Menu.Item>
      )}
      {canShare && (
        <Menu.Item icon={<Share2 className="size-icon-sm" />} onSelect={() => actions.onShare!(item)}>
          Share…
        </Menu.Item>
      )}
      {actions.onShowInDrive && item.type !== "folder" && (
        <Menu.Item icon={<FolderSearch className="size-icon-sm" />} onSelect={() => actions.onShowInDrive!(item)}>
          Show in Drive
        </Menu.Item>
      )}
      {canTogglePartner && (
        <Menu.Item
          icon={<Handshake className={`size-icon-sm ${itemPartnerVisible ? "text-accent-teal" : ""}`} />}
          onSelect={() => onTogglePartnerVisible!(item, !itemPartnerVisible)}
        >
          {itemPartnerVisible ? "Stop sharing with partner" : "Share with partner"}
        </Menu.Item>
      )}
      {item.type === "folder" && isPageFolder(item) && actions.onFolderSettings && actions.canFolderSettings?.(item) && (
        <Menu.Item icon={<SlidersHorizontal className="size-icon-sm" />} onSelect={() => actions.onFolderSettings!(item)}>
          Folder settings…
        </Menu.Item>
      )}
      {(canRename || canMove || canCopy) && <Menu.Separator />}
      {canCopy && (
        <Menu.Item icon={<Copy className="size-icon-sm" />} onSelect={() => actions.onRequestCopy!(item)}>
          Copy to…
        </Menu.Item>
      )}
      {canRename &&
        guarded(
          "rename",
          <Menu.Item icon={<Pencil className="size-icon-sm" />} disabled={off("rename")} onSelect={() => setTimeout(() => actions.onRename(item), 0)}>
            Rename
          </Menu.Item>,
        )}
      {canMove &&
        guarded(
          "move",
          <Menu.Item icon={<FolderInput className="size-icon-sm" />} disabled={off("move")} onSelect={() => actions.onRequestMove(item)}>
            Move to…
          </Menu.Item>,
        )}
      {canDelete && (
        <>
          <Menu.Separator />
          {guarded(
            "delete",
            <Menu.Item icon={<Trash2 className="size-icon-sm" />} destructive disabled={off("delete")} onSelect={() => actions.onDelete(item)}>
              Delete
            </Menu.Item>,
          )}
        </>
      )}
    </>
  );
}

export function RowActionsMenu({
  item,
  actions,
  onOpen,
  onToggleFavorite,
  onTogglePartnerVisible,
  card = false,
}: {
  item: DriveItem;
  actions: RowActions;
  onOpen: () => void;
  onToggleFavorite?: (item: DriveItem) => void;
  onTogglePartnerVisible?: (item: DriveItem, next: boolean) => void;
  /** On a picture card: always shown, 32px, with no button beside it. */
  card?: boolean;
}) {
  return (
    <>
    {!card && <OpenBesideButton item={item} />}
    <Menu
      align="right"
      ariaLabel="Item actions"
      trigger={
        <button
          type="button"
          aria-label={`Actions for ${item.title || "item"}`}
          data-testid={`drive-item-actions-${item.id}`}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className={card ? iconButtonClass("md") : iconButtonClass("sm", ROW_ACTION_REVEAL)}
        >
          <MoreHorizontal className="size-icon" />
        </button>
      }
    >
      {itemMenuItems(item, actions, onOpen, onToggleFavorite, onTogglePartnerVisible)}
    </Menu>
    </>
  );
}
