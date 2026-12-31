export const SUMMARY_MAX = 140;
export const LINK_NAME_MAX = 60;
export const LINKS_MAX = 20;

type OwnUrls = { deploymentUrl: string | null; repoUrls: string[]; figmaUrls: string[] };

/** The links set in Details. A saved name for one of these renames it instead of adding a link. */
export function ownUrls(project: OwnUrls): string[] {
  return [...(project.deploymentUrl ? [project.deploymentUrl] : []), ...project.figmaUrls, ...project.repoUrls];
}

/** The address to store, or null if it isn't a web link. A missing https:// is added. */
export function normalizeLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}
