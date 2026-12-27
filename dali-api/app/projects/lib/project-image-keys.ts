import { hasUnsafeKeyChars } from "~/lib/upload-keys";

/**
 * Whether a cover or showcase value may be saved on this project. Stored object
 * keys get signed for anyone who can see the project, so a key has to be one
 * uploaded for this project or one the project already uses. Links and cover
 * patterns are never signed and pass through.
 */
export function isProjectImageValueAllowed(
  value: string,
  projectId: string,
  alreadyStored: Iterable<string | null | undefined> = [],
): boolean {
  if (!value.startsWith("uploads/")) return true;
  if ([...alreadyStored].includes(value)) return true;
  if (hasUnsafeKeyChars(value)) return false;
  const prefix = `uploads/project-images/${projectId}/`;
  if (!value.startsWith(prefix)) return false;
  const rest = value.slice(prefix.length).split("/");
  if (rest.some((s) => s === "" || s === "." || s === "..")) return false;
  return rest.length === 1 || (rest.length === 2 && (rest[0] === "media" || rest[0] === "thumbs"));
}
