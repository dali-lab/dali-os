const REVOKED_PREFIX = "link_revoked:";

export const READ_FAILURES_BEFORE_NOTICE = 3;

export function tagRevokedLinks(error: string, linkIds: Iterable<string>): string {
  const ids = [...new Set(linkIds)];
  return ids.length > 0 ? `${REVOKED_PREFIX}${ids.join(",")}|${error}` : error;
}

export function revokedLinkIds(error: string | null | undefined): string[] {
  if (!error?.startsWith(REVOKED_PREFIX)) return [];
  const head = error.slice(REVOKED_PREFIX.length).split("|", 1)[0] ?? "";
  return head.split(",").filter(Boolean);
}
