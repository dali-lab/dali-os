import type { DriveItem } from "~/drive/lib/drive.server";

/** True when this item's placement lives on `Page`, not on a `folderPageId`. */
export function isPageItem(item: DriveItem): boolean {
  return item.type === "doc" || item.type === "folder";
}

export type DestDrive = { workspaceType: "Lab" | "Project" | "EducationOffering"; workspaceId: string | null };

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

/** The `error` message an API route returned, if it sent one. */
export async function driveErrorFrom(res: Response): Promise<string | undefined> {
  return ((await res.json().catch(() => ({}))) as { error?: string }).error;
}
