import type { ItemCapabilities } from "~/lib/item-capabilities";

export type DriveItemCan = Pick<ItemCapabilities, "edit" | "organize" | "delete" | "share">;

export type CanAction = keyof DriveItemCan;

export const FULL_CAN: DriveItemCan = { edit: true, organize: true, delete: true, share: true };
export const NO_CAN: DriveItemCan = { edit: false, organize: false, delete: false, share: false };

export function toCan(caps: Pick<ItemCapabilities, "edit" | "organize" | "delete" | "share">): DriveItemCan {
  return { edit: caps.edit, organize: caps.organize, delete: caps.delete, share: caps.share };
}

/** Items without `can` (virtual rows, older payloads) are treated as allowed; the server still enforces. */
export function canDo(item: { can?: DriveItemCan }, action: CanAction): boolean {
  return item.can ? item.can[action] : true;
}

export function cannotMoveReason(item: { can?: DriveItemCan }): string | null {
  return canDo(item, "organize") ? null : "You can view this but not move it";
}

export function cannotRenameReason(item: { can?: DriveItemCan }): string | null {
  return canDo(item, "edit") ? null : "You can view this but not rename it";
}

export function cannotDeleteReason(item: { can?: DriveItemCan }): string | null {
  return canDo(item, "delete") ? null : "You can view this but not delete it";
}

type Placed = { id: string; type: string; parentFolderId: string | null; can?: DriveItemCan };

/** Files take their folder's capabilities; a loose file takes `rootFile`. Items that already carry `can` keep it. */
export function withFileCan<T extends Placed>(items: T[], rootFile: DriveItemCan): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return items.map((item) => {
    if (item.can || item.type !== "file") return item;
    const parent = item.parentFolderId ? byId.get(item.parentFolderId) : undefined;
    return { ...item, can: parent?.can ?? rootFile };
  });
}

/** Attaches `can` from `byId` to the items that have an entry. */
export function withCanById<T extends { id: string }>(items: T[], byId: ReadonlyMap<string, DriveItemCan>): (T & { can?: DriveItemCan })[] {
  return items.map((item) => {
    const can = byId.get(item.id);
    return can ? { ...item, can } : item;
  });
}
