import { githubAppClient } from "~/lib/github";
import { logError } from "~/lib/log.server";

const DEFAULT_REPO = "dali-os";

export function previewRepo(): { owner: string; repo: string } | null {
  const full = process.env.INFRA_PREVIEW_REPO;
  if (full) {
    const [owner, repo] = full.split("/");
    return owner && repo ? { owner, repo } : null;
  }
  const owner = process.env.GITHUB_ORG;
  return owner ? { owner, repo: DEFAULT_REPO } : null;
}

export function pullUrl(pr: number): string | null {
  const repo = previewRepo();
  return repo ? `https://github.com/${repo.owner}/${repo.repo}/pull/${pr}` : null;
}

/** Numbers of the open pull requests, or null when GitHub can't be asked. */
export async function openPullNumbers(): Promise<number[] | null> {
  const repo = previewRepo();
  if (!repo) return null;
  try {
    const pulls = await githubAppClient().paginate(githubAppClient().rest.pulls.list, {
      ...repo,
      state: "open",
      per_page: 100,
    });
    return pulls.map((p) => p.number);
  } catch (err) {
    logError("infra.open-prs", err);
    return null;
  }
}
