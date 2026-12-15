import type { DriveItem } from "~/drive/lib/drive.server";

/** How long a move or trash toast stays up: long enough to reach for Undo. */
export const ACTION_TOAST_MS = 8000;

const PATH_SEPARATOR = " ▸ ";

export function pathLabel(parts: string[]): string {
  return parts.filter(Boolean).join(PATH_SEPARATOR);
}

export function quoted(title: string | null | undefined): string {
  return `“${title?.trim() || "Untitled"}”`;
}

function countOf(n: number): string {
  return `${n} item${n === 1 ? "" : "s"}`;
}

/** The thing a sentence is about: its title for one item, a count for several. */
function subject(titles: string[]): string {
  return titles.length === 1 ? quoted(titles[0]) : countOf(titles.length);
}

const into = (destination: string | null | undefined) => (destination ? ` to ${destination}` : "");

/**
 * `Moved “X” to Core ▸ Meetings`, `Moved 4 items to Core ▸ Meetings`, or
 * `Moved 3 of 4 items to Core ▸ Meetings` when `attempted` is more than landed.
 * The destination is left off when it isn't known.
 */
export function movedToast({
  titles,
  attempted = titles.length,
  destination,
  renamedTo = [],
}: {
  titles: string[];
  attempted?: number;
  destination?: string | null;
  /** The new names of items the server had to number to avoid a clash. */
  renamedTo?: string[];
}): string {
  if (attempted > titles.length) return `Moved ${titles.length} of ${countOf(attempted)}${into(destination)}`;
  const renamed =
    renamedTo.length === 0 ? "" : titles.length === 1 ? ` as ${quoted(renamedTo[0])}` : `, ${renamedTo.length} renamed to avoid a clash`;
  return `Moved ${subject(titles)}${into(destination)}${renamed}`;
}

/** The toast after trashing; `inside` is how many items the server took with a single folder. */
export function trashedToast(items: Array<Pick<DriveItem, "title">>, inside = 0): string {
  const within = items.length === 1 && inside > 0 ? ` and ${countOf(inside)} inside` : "";
  return `Moved ${subject(items.map((i) => i.title))}${within} to Trash`;
}

/** The confirmation after Undo on a trash toast; `where` names the drive an item came back to when its folder could not. */
export function restoredToast(titles: string[], where?: string | null): string {
  return `Restored ${subject(titles)}${where ? ` to ${where}` : ""}`;
}

/** The drive's name as a person knows it, from the workspace a restore re-homed an item to. */
export function driveName(
  scopes: Array<{ id: string; label: string; items: Array<{ id: string; title: string; parentFolderId: string | null }> }>,
  drive: { workspaceType: string; workspaceId: string | null },
): string {
  if (drive.workspaceType === "Member") return "My Drive";
  if (drive.workspaceType === "Lab") return scopes.find((s) => s.id === "lab")?.label ?? "Lab-wide";
  if (drive.workspaceType === "Core") return scopes.find((s) => s.id === "core")?.label ?? "Core";
  const groups = drive.workspaceType === "Project" ? ["projects", "projects-all"] : ["education"];
  const row = scopes
    .filter((s) => groups.includes(s.id))
    .flatMap((s) => s.items)
    .find((i) => i.id === drive.workspaceId && i.parentFolderId === null);
  return row?.title ?? (drive.workspaceType === "Project" ? "its project" : "its course");
}

type PathScope = {
  label: string;
  rootFolderId?: string | null;
  items: Array<Pick<DriveItem, "id" | "title" | "parentFolderId">>;
};

/**
 * A destination as a full path, drive first: `Core ▸ Meetings ▸ Weekly`.
 * `folderId` null (or the scope's own root folder) names the drive alone. The
 * walk stops at the drive's root folder, which is not a level the user sees.
 */
export function destinationLabel(scope: PathScope, folderId: string | null): string {
  const byId = new Map(scope.items.map((it) => [it.id, it]));
  const chain: string[] = [];
  const seen = new Set<string>();
  let cursor = folderId;
  while (cursor && cursor !== scope.rootFolderId && !seen.has(cursor)) {
    seen.add(cursor);
    const folder = byId.get(cursor);
    if (!folder) break;
    chain.unshift(folder.title || "Untitled folder");
    cursor = folder.parentFolderId;
  }
  return pathLabel([scope.label, ...chain]);
}

/** `Copied “X” to Core ▸ Meetings`, with how many items came along for a folder. */
export function copiedToast({ title, destination, inside = 0 }: { title: string; destination?: string | null; inside?: number }): string {
  const within = inside > 0 ? ` and ${countOf(inside)} inside` : "";
  return `Copied ${quoted(title)}${within}${into(destination)}`;
}
