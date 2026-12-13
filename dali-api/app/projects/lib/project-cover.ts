/** Where a project cover's small copy lives, or null for a value that isn't an uploaded cover. */
export function projectCoverThumbKey(key: string): string | null {
  const m = /^uploads\/project-images\/([^/]+)\/([^/]+)$/.exec(key);
  return m ? `uploads/project-images/${m[1]}/thumbs/${m[2]}` : null;
}
