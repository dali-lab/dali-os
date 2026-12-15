import type { DriveItem } from "~/drive/lib/drive.server";
import { canDo, cannotDeleteReason, cannotMoveReason, cannotRenameReason } from "~/drive/lib/item-can";

export type MenuEntry =
  | "open"
  | "download"
  | "favorite"
  | "share"
  | "partner"
  | "rename"
  | "copy"
  | "move"
  | "delete";

/** Which actions a row's menu offers, in order. Rename, Move and Delete stay listed when the viewer lacks the capability, so the menu can say why they are off. */
export function menuEntries(
  item: DriveItem,
  caps: { share: boolean; favorite: boolean; partner: boolean; readOnly?: boolean; copy?: boolean },
): MenuEntry[] {
  if (item.type === "folder" && item.system) return ["open"];
  const isPage = item.type === "doc" || item.type === "folder";
  const entries: MenuEntry[] = ["open"];
  if (item.type === "file") entries.push("download");
  if ((isPage || item.type === "form") && caps.favorite) entries.push("favorite");
  if ((isPage || item.type === "form" || item.type === "file") && caps.share && canDo(item, "share")) entries.push("share");
  if ((item.type === "doc" || item.type === "file") && caps.partner) entries.push("partner");
  const copyable = item.type === "file" || item.type === "folder" || (item.type === "doc" && !item.isNotebook);
  if (caps.copy && copyable) entries.push("copy");
  if (!caps.readOnly && (isPage || item.type === "file" || item.type === "form" || item.type === "agreement")) {
    entries.push("rename");
  }
  if (!caps.readOnly) entries.push("move");
  if (!caps.readOnly && (isPage || item.type === "file" || item.type === "form")) {
    entries.push("delete");
  }
  return entries;
}

export function canRenameInPlace(item: DriveItem): boolean {
  return !(item.type === "folder" && item.system) && canDo(item, "edit");
}

/** Why a listed entry is switched off for this viewer, or null when it works. */
export function entryDisabledReason(item: DriveItem, entry: MenuEntry): string | null {
  if (entry === "rename") return cannotRenameReason(item);
  if (entry === "move") return cannotMoveReason(item);
  if (entry === "delete") return cannotDeleteReason(item);
  return null;
}
