import { githubAppClient, isNotFound } from "~/lib/github";
import { logError } from "~/lib/log.server";
import { DEPLOY_WORKFLOW_FILE } from "./deploy-files";
import { githubPermissionMessage, isGitHubPermissionError, SetupStepError } from "./errors.server";
import { sealSecretForGitHub } from "./sealed-box.server";
import type { SetupTemplate, TemplateBadge } from "./types";

export function githubOrg(): string {
  const org = process.env.GITHUB_ORG;
  if (!org) throw new SetupStepError("GitHub isn't connected to DALI OS yet. An admin needs to set the GitHub organization.");
  return org;
}

export async function withPermission<T>(permission: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isGitHubPermissionError(err)) {
      logError("infra.setup.github-permission", err, { permission });
      throw new SetupStepError(githubPermissionMessage(permission), { cause: err });
    }
    throw err;
  }
}

export type TemplateProbe = { dockerfile: boolean; flyToml: boolean; deployWorkflow: boolean };

export function badgeFor(probe: TemplateProbe): TemplateBadge {
  if (!probe.dockerfile) return "needs-dockerfile";
  return probe.flyToml && probe.deployWorkflow ? "deploys" : "adds-files";
}

async function probeTemplate(org: string, repo: string): Promise<TemplateProbe> {
  const gh = githubAppClient();
  const names = async (path: string): Promise<string[]> => {
    try {
      const res = await gh.rest.repos.getContent({ owner: org, repo, path });
      return Array.isArray(res.data) ? res.data.map((f) => f.name) : [];
    } catch (err) {
      if (isNotFound(err)) return [];
      throw err;
    }
  };
  const [root, workflows] = await Promise.all([names(""), names(".github/workflows")]);
  return {
    dockerfile: root.includes("Dockerfile"),
    flyToml: root.includes("fly.toml"),
    deployWorkflow: workflows.some((w) => /fly/i.test(w)),
  };
}

const TEMPLATE_TTL_MS = 60 * 60 * 1000;
let templateCache: { at: number; templates: SetupTemplate[] } | null = null;

export function clearTemplateCache() {
  templateCache = null;
}

export async function listSetupTemplates(now = Date.now()): Promise<SetupTemplate[]> {
  if (templateCache && now - templateCache.at < TEMPLATE_TTL_MS) return templateCache.templates;
  const org = githubOrg();
  const gh = githubAppClient();
  const repos = await withPermission("Metadata (read)", () =>
    gh.paginate(gh.rest.repos.listForOrg, { org, type: "all", per_page: 100 }),
  );
  const candidates = repos.filter((r) => r.is_template && !r.archived);
  const templates: SetupTemplate[] = [];
  for (const r of candidates) {
    let badge: TemplateBadge = "needs-dockerfile";
    try {
      badge = badgeFor(await withPermission("Contents (read)", () => probeTemplate(org, r.name)));
    } catch (err) {
      logError("infra.setup.template-probe", err, { template: r.name });
    }
    templates.push({ name: r.name, description: r.description ?? null, pushedAt: r.pushed_at ?? null, badge });
  }
  templates.sort((a, b) => (b.pushedAt ?? "").localeCompare(a.pushedAt ?? ""));
  templateCache = { at: now, templates };
  return templates;
}

export async function repoExists(name: string): Promise<boolean> {
  try {
    await githubAppClient().rest.repos.get({ owner: githubOrg(), repo: name });
    return true;
  } catch (err) {
    if (isNotFound(err)) return false;
    throw err;
  }
}

export async function createRepo(name: string, template: string | null): Promise<void> {
  const org = githubOrg();
  const gh = githubAppClient();
  if (template) {
    await withPermission("Administration (write) and Contents (read)", () =>
      gh.rest.repos.createUsingTemplate({ template_owner: org, template_repo: template, owner: org, name, private: true }),
    );
  } else {
    await withPermission("Administration (write)", () =>
      gh.rest.repos.createInOrg({ org, name, private: true, auto_init: true }),
    );
  }
}

export async function deleteRepo(name: string): Promise<void> {
  await withPermission("Administration (write)", () =>
    githubAppClient().rest.repos.delete({ owner: githubOrg(), repo: name }),
  );
}

export async function waitForRepoContent(name: string, attempts = 10, delayMs = 1500): Promise<boolean> {
  const gh = githubAppClient();
  for (let i = 0; i < attempts; i++) {
    try {
      await gh.rest.repos.getContent({ owner: githubOrg(), repo: name, path: "" });
      return true;
    } catch (err) {
      if (!isNotFound(err) && (err as { status?: number }).status !== 409) throw err;
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return false;
}

export async function fileExists(repo: string, path: string): Promise<boolean> {
  try {
    await githubAppClient().rest.repos.getContent({ owner: githubOrg(), repo, path });
    return true;
  } catch (err) {
    if (isNotFound(err)) return false;
    throw err;
  }
}

export async function putFile(repo: string, path: string, content: string, message: string): Promise<void> {
  const permission = path.startsWith(".github/workflows/") ? "Workflows (write)" : "Contents (write)";
  await withPermission(permission, () =>
    githubAppClient().rest.repos.createOrUpdateFileContents({
      owner: githubOrg(),
      repo,
      path,
      message,
      content: Buffer.from(content).toString("base64"),
    }),
  );
}

export async function setActionsSecret(repo: string, name: string, value: string): Promise<void> {
  const gh = githubAppClient();
  const owner = githubOrg();
  await withPermission("Secrets (write)", async () => {
    const { data: key } = await gh.rest.actions.getRepoPublicKey({ owner, repo });
    await gh.rest.actions.createOrUpdateRepoSecret({
      owner,
      repo,
      secret_name: name,
      encrypted_value: sealSecretForGitHub(value, key.key),
      key_id: key.key_id,
    });
  });
}

export type DeployRun = { status: string | null; conclusion: string | null; htmlUrl: string; createdAt: string };

export async function latestDeployRun(repo: string): Promise<DeployRun | null> {
  const gh = githubAppClient();
  const owner = githubOrg();
  const res = await withPermission("Actions (read)", () =>
    gh.rest.actions.listWorkflowRunsForRepo({ owner, repo, per_page: 10 }),
  );
  const run =
    res.data.workflow_runs.find((r) => r.path?.endsWith(DEPLOY_WORKFLOW_FILE)) ??
    res.data.workflow_runs.find((r) => /fly|deploy/i.test(`${r.name ?? ""} ${r.path ?? ""}`));
  return run
    ? { status: run.status, conclusion: run.conclusion, htmlUrl: run.html_url, createdAt: run.created_at }
    : null;
}

export async function dispatchDeploy(repo: string): Promise<boolean> {
  try {
    await githubAppClient().rest.actions.createWorkflowDispatch({
      owner: githubOrg(),
      repo,
      workflow_id: DEPLOY_WORKFLOW_FILE,
      ref: "main",
    });
    return true;
  } catch (err) {
    logError("infra.setup.dispatch", err, { repo });
    return false;
  }
}
