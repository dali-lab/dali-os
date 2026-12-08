import type { DriveItem } from "~/drive/lib/drive.server";
import type { AccessChange } from "~/drive/lib/access-change";

/** True when this item's placement lives on `Page`, not on a `folderPageId`. */
export function isPageItem(item: DriveItem): boolean {
  return item.type === "doc" || item.type === "folder";
}

export type DestDrive = { workspaceType: "Lab" | "Core" | "Project" | "EducationOffering"; workspaceId: string | null };

function itemTypeOf(item: DriveItem): "page" | "file" | "form" | "rubric" | "agreement" {
  return isPageItem(item) ? "page" : (item.type as "file" | "form" | "rubric" | "agreement");
}

/**
 * Re-file `item` into `destFolderPageId`. A folder carries its own drive; `destDrive` names the drive
 * for a top-level move (null folder). Returns the raw response so the caller can decide what to say.
 */
export function moveDriveItem(
  item: DriveItem,
  destFolderPageId: string | null,
  destDrive?: DestDrive | null,
): Promise<Response> {
  return fetch("/api/drive/move", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      itemType: itemTypeOf(item),
      itemId: item.id,
      destFolderPageId,
      ...(destDrive ? { destDrive } : {}),
    }),
  });
}

/** What the server reports about a move it made. */
export type MovedInfo = {
  from: { workspaceType: string; workspaceId: string | null; parentPageId: string | null };
  to: { workspaceType: string; workspaceId: string | null; parentPageId: string | null };
  workspaceChanged: boolean;
  renamedTo: string | null;
};

/** The server's account of a finished move; null when the response carried none. */
export async function movedFrom(res: Response): Promise<MovedInfo | null> {
  const source = typeof res.clone === "function" ? res.clone() : res;
  const body = (await source.json?.().catch(() => null)) as { moved?: MovedInfo } | null | undefined;
  return body?.moved ?? null;
}

/** True when the server left the item exactly where it was. */
export function didNotMove(moved: MovedInfo | null): boolean {
  return !!moved && !moved.workspaceChanged && (moved.from.parentPageId ?? null) === (moved.to.parentPageId ?? null);
}

/** Who gains and loses access if `items` moved there. Nothing is written. Null when the server could not say. */
export async function previewMove(
  items: DriveItem[],
  destFolderPageId: string | null,
  destDrive?: DestDrive | null,
): Promise<AccessChange | null> {
  const [first, ...rest] = items;
  const res = await fetch("/api/drive/move", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      itemType: itemTypeOf(first),
      itemId: first.id,
      ...(rest.length ? { alsoItems: rest.map((i) => ({ itemType: itemTypeOf(i), itemId: i.id })) } : {}),
      destFolderPageId,
      ...(destDrive ? { destDrive } : {}),
      preview: true,
    }),
  }).catch(() => null);
  if (!res?.ok) return null;
  return (await res.json().catch(() => null)) as AccessChange | null;
}

/** The `error` message an API route returned, if it sent one. */
export async function driveErrorFrom(res: Response): Promise<string | undefined> {
  return ((await res.json().catch(() => ({}))) as { error?: string }).error;
}

export type CopyDrive = { workspaceType: "Member" | "Lab" | "Core" | "Project" | "EducationOffering"; workspaceId: string | null };

/** Copy `item` into a folder, or a drive's top level when `destFolderPageId` is null. Returns the raw response. */
export function copyDriveItem(item: DriveItem, destFolderPageId: string | null, destDrive?: CopyDrive | null): Promise<Response> {
  return fetch("/api/drive/copy", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      item: { type: item.type === "file" ? "file" : "page", id: item.id },
      target: { folderId: destFolderPageId, ...(destDrive ? { drive: destDrive } : {}) },
    }),
  });
}
