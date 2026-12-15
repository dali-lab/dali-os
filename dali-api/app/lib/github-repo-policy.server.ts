import { getEnv } from "~/lib/env.server";

const DEFAULT_REPO_ORG = "dali-lab";

function splitEnv(v: string | undefined): string[] {
  return (v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export function allowedRepoOrgs(): string[] {
  const env = getEnv();
  const lab = env.GITHUB_ORG?.trim().toLowerCase() || DEFAULT_REPO_ORG;
  return [...new Set([lab, ...splitEnv(env.GITHUB_ALLOWED_REPO_ORGS)])];
}

export function protectedRepos(): string[] {
  return splitEnv(getEnv().GITHUB_PROTECTED_REPOS);
}

export function protectedTeams(): string[] {
  return splitEnv(getEnv().GITHUB_PROTECTED_TEAMS);
}

export function normalizeGithubTeamSlug(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  return trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const TEAM_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/;

/** Whether DALI OS may create or fill this org team for a project. */
export function isAllowedTeamSlug(slug: string): boolean {
  return TEAM_SLUG.test(slug) && !protectedTeams().includes(slug);
}

const NAME = "[A-Za-z0-9](?:[A-Za-z0-9._-]{0,98}[A-Za-z0-9_])?";
const REPO_URL = new RegExp(`^https://github\\.com/(${NAME})/(${NAME})$`);
const OWNER_REPO = new RegExp(`^${NAME}/${NAME}$`);

/** "owner/repo" for an https GitHub repo link, else null. */
export function parseGithubRepoUrl(raw: string): string | null {
  const cleaned = raw.trim().replace(/\/+$/, "").replace(/\.git$/, "");
  const m = REPO_URL.exec(cleaned);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Whether DALI OS may act on this "owner/repo" with the lab's GitHub App. */
export function isAllowedRepo(ownerRepo: string): boolean {
  if (!OWNER_REPO.test(ownerRepo)) return false;
  const lower = ownerRepo.toLowerCase();
  return allowedRepoOrgs().includes(lower.split("/")[0]) && !protectedRepos().includes(lower);
}

export function repoUrlRule(): string {
  return `Repos must be https://github.com links in ${allowedRepoOrgs().join(" or ")}.`;
}

/** "owner/repo" from a stored Project.repoUrls entry (URL, ssh remote or slug), else null. */
export function normalizeRepo(input: string): string | null {
  let s = input.trim();
  s = s.replace(/^https?:\/\/[^/]+\//, "");
  s = s.replace(/^git@[^:]+:/, "");
  s = s.replace(/\.git$/, "");
  s = s.replace(/\/+$/, "");
  return /^[^/\s]+\/[^/\s]+$/.test(s) ? s : null;
}

/** A mirror only acts on a repo that is allowed and still recorded on the task's project. */
export function isProjectMirrorRepo(repo: string, projectRepoUrls: string[]): boolean {
  return isAllowedRepo(repo) && projectRepoUrls.some((u) => normalizeRepo(u) === repo);
}
