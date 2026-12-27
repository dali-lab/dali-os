export type AccessPermission = "View" | "Comment" | "Edit" | "FullAccess";

/** Someone who reaches an item through its space or a folder above it, never by a share on the item itself. */
export type AccessSourceRow = {
  key: string;
  label: string;
  count?: number;
  permission: AccessPermission;
  origin: "space" | "folder" | "general";
  /** "From the Bike Share space", "From folder Research", "From the lab". */
  originText: string;
  folderId?: string;
};

export type AccessSources = {
  rows: AccessSourceRow[];
  /** "the Bike Share space" or "the lab"; null where nothing comes from a space. */
  spaceName: string | null;
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Where to change an inherited row, since it can't be removed from the item. */
export function inheritedHint(row: Pick<AccessSourceRow, "origin">): string {
  return row.origin === "folder" ? "Change it on the folder." : "Set by where it is. Move it to change it.";
}

/** The line that says the item is open to people because of its space, or null when it isn't. */
export function spaceAccessNote(sources: AccessSources): string | null {
  const fromSpace = sources.rows.filter((r) => r.origin === "space");
  if (fromSpace.length === 0 || !sources.spaceName) return null;
  const audience = fromSpace.map((r, i) => (i === 0 ? upperFirst(r.label) : lowerFirst(r.label))).join(" and ");
  return `${audience} can see this because it's in ${sources.spaceName}. To keep it from them, move it to My Drive or to a folder with limited access.`;
}
