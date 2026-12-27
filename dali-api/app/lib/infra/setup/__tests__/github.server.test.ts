import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));

const gh = vi.hoisted(() => ({
  paginate: vi.fn(),
  rest: {
    repos: {
      listForOrg: vi.fn(),
      getContent: vi.fn(),
      get: vi.fn(),
      createUsingTemplate: vi.fn(),
      createInOrg: vi.fn(),
      createOrUpdateFileContents: vi.fn(),
      delete: vi.fn(),
    },
    actions: {
      getRepoPublicKey: vi.fn(),
      createOrUpdateRepoSecret: vi.fn(),
      listWorkflowRunsForRepo: vi.fn(),
      createWorkflowDispatch: vi.fn(),
    },
  },
}));

vi.mock("~/lib/github", () => ({
  githubAppClient: () => gh,
  isNotFound: (e: unknown) => (e as { status?: number })?.status === 404,
}));
vi.mock("~/lib/log.server", () => ({ logError: vi.fn() }));
vi.mock("../sealed-box.server", () => ({ sealSecretForGitHub: vi.fn((v: string) => `sealed(${v})`) }));
vi.mock("~/lib/env.server", () => ({ getEnv: () => ({}) }));

import {
  badgeFor,
  clearTemplateCache,
  createRepo,
  dispatchDeploy,
  latestDeployRun,
  listSetupTemplates,
  putFile,
  repoExists,
  setActionsSecret,
  withPermission,
} from "../github.server";

const notFound = () => Object.assign(new Error("Not Found"), { status: 404 });
const forbidden = () => Object.assign(new Error("Resource not accessible by integration"), { status: 403 });

beforeEach(() => {
  vi.resetAllMocks();
  clearTemplateCache();
  process.env.GITHUB_ORG = "dali-lab";
});

describe("badgeFor", () => {
  it("maps probes to badges", () => {
    expect(badgeFor({ dockerfile: true, flyToml: true, deployWorkflow: true })).toBe("deploys");
    expect(badgeFor({ dockerfile: true, flyToml: false, deployWorkflow: true })).toBe("adds-files");
    expect(badgeFor({ dockerfile: true, flyToml: true, deployWorkflow: false })).toBe("adds-files");
    expect(badgeFor({ dockerfile: false, flyToml: true, deployWorkflow: true })).toBe("needs-dockerfile");
  });
});

describe("listSetupTemplates", () => {
  const repos = [
    { name: "react-template", is_template: true, archived: false, description: "Full-stack", pushed_at: "2026-10-01T00:00:00Z" },
    { name: "old-template", is_template: true, archived: true, description: null, pushed_at: "2020-01-01T00:00:00Z" },
    { name: "not-a-template", is_template: false, archived: false, description: null, pushed_at: "2026-11-01T00:00:00Z" },
    { name: "data-template", is_template: true, archived: false, description: "Python", pushed_at: "2025-09-01T00:00:00Z" },
  ];

  function stubContents() {
    gh.paginate.mockResolvedValue(repos);
    gh.rest.repos.getContent.mockImplementation(async ({ repo, path }: { repo: string; path: string }) => {
      if (repo === "react-template" && path === "") return { data: [{ name: "Dockerfile" }, { name: "fly.toml" }] };
      if (repo === "react-template" && path === ".github/workflows") return { data: [{ name: "fly-deploy.yml" }] };
      if (repo === "data-template" && path === "") return { data: [{ name: "README.md" }] };
      throw notFound();
    });
  }

  it("lists only live, unarchived templates with badges, newest first", async () => {
    stubContents();
    const out = await listSetupTemplates();
    expect(out.map((t) => [t.name, t.badge])).toEqual([
      ["react-template", "deploys"],
      ["data-template", "needs-dockerfile"],
    ]);
    expect(gh.paginate).toHaveBeenCalledWith(gh.rest.repos.listForOrg, { org: "dali-lab", type: "all", per_page: 100 });
  });

  it("caches the probe for an hour", async () => {
    stubContents();
    const t0 = 1_000_000;
    await listSetupTemplates(t0);
    await listSetupTemplates(t0 + 59 * 60_000);
    expect(gh.paginate).toHaveBeenCalledTimes(1);
    await listSetupTemplates(t0 + 61 * 60_000);
    expect(gh.paginate).toHaveBeenCalledTimes(2);
  });

  it("keeps a template in the list when its probe fails", async () => {
    gh.paginate.mockResolvedValue([repos[0]]);
    gh.rest.repos.getContent.mockRejectedValue(Object.assign(new Error("boom"), { status: 500 }));
    const out = await listSetupTemplates();
    expect(out).toHaveLength(1);
    expect(out[0].badge).toBe("needs-dockerfile");
  });
});

describe("repos", () => {
  it("creates from a template as a private repo in the org", async () => {
    await createRepo("trail-map", "react-template");
    expect(gh.rest.repos.createUsingTemplate).toHaveBeenCalledWith({
      template_owner: "dali-lab",
      template_repo: "react-template",
      owner: "dali-lab",
      name: "trail-map",
      private: true,
    });
  });

  it("creates an empty repo with a README when no template is chosen", async () => {
    await createRepo("trail-map", null);
    expect(gh.rest.repos.createInOrg).toHaveBeenCalledWith({ org: "dali-lab", name: "trail-map", private: true, auto_init: true });
  });

  it("says which permission is missing when GitHub refuses", async () => {
    gh.rest.repos.createUsingTemplate.mockRejectedValue(forbidden());
    await expect(createRepo("x", "t")).rejects.toThrow("missing the Administration (write) and Contents (read) permission");
  });

  it("reports whether a repo exists", async () => {
    gh.rest.repos.get.mockResolvedValueOnce({}).mockRejectedValueOnce(notFound());
    expect(await repoExists("a")).toBe(true);
    expect(await repoExists("b")).toBe(false);
  });

  it("rethrows other errors from the exists check", async () => {
    gh.rest.repos.get.mockRejectedValue(Object.assign(new Error("x"), { status: 500 }));
    await expect(repoExists("a")).rejects.toThrow("x");
  });

  it("needs a configured org", async () => {
    delete process.env.GITHUB_ORG;
    await expect(repoExists("a")).rejects.toThrow("organization");
  });

  it("names the Workflows permission for workflow files and Contents for others", async () => {
    gh.rest.repos.createOrUpdateFileContents.mockRejectedValue(forbidden());
    await expect(putFile("r", ".github/workflows/fly-deploy.yml", "x", "m")).rejects.toThrow("Workflows (write)");
    await expect(putFile("r", "fly.toml", "x", "m")).rejects.toThrow("Contents (write)");
  });

  it("commits file content as base64", async () => {
    await putFile("r", "fly.toml", "hello", "Add Fly config");
    expect(gh.rest.repos.createOrUpdateFileContents).toHaveBeenCalledWith(
      expect.objectContaining({ owner: "dali-lab", repo: "r", path: "fly.toml", content: Buffer.from("hello").toString("base64") }),
    );
  });
});

describe("setActionsSecret", () => {
  it("seals the value with the repo's key and stores it by name", async () => {
    gh.rest.actions.getRepoPublicKey.mockResolvedValue({ data: { key: "PUB", key_id: "k1" } });
    await setActionsSecret("r", "FLY_API_TOKEN", "FlyV1 abc");
    expect(gh.rest.actions.createOrUpdateRepoSecret).toHaveBeenCalledWith({
      owner: "dali-lab",
      repo: "r",
      secret_name: "FLY_API_TOKEN",
      encrypted_value: "sealed(FlyV1 abc)",
      key_id: "k1",
    });
  });

  it("names the Secrets permission when refused", async () => {
    gh.rest.actions.getRepoPublicKey.mockRejectedValue(forbidden());
    await expect(setActionsSecret("r", "X", "v")).rejects.toThrow("Secrets (write)");
  });
});

describe("deploy runs", () => {
  it("picks the Fly deploy workflow run", async () => {
    gh.rest.actions.listWorkflowRunsForRepo.mockResolvedValue({
      data: {
        workflow_runs: [
          { name: "CI", path: ".github/workflows/ci.yml", status: "completed", conclusion: "success", html_url: "u1", created_at: "2026-12-01T00:00:00Z" },
          { name: "Fly deploy", path: ".github/workflows/fly-deploy.yml", status: "in_progress", conclusion: null, html_url: "u2", created_at: "2026-12-01T00:01:00Z" },
        ],
      },
    });
    expect(await latestDeployRun("r")).toEqual({ status: "in_progress", conclusion: null, htmlUrl: "u2", createdAt: "2026-12-01T00:01:00Z" });
  });

  it("returns null when nothing has run", async () => {
    gh.rest.actions.listWorkflowRunsForRepo.mockResolvedValue({ data: { workflow_runs: [] } });
    expect(await latestDeployRun("r")).toBeNull();
  });

  it("dispatches on main and reports failure without throwing", async () => {
    expect(await dispatchDeploy("r")).toBe(true);
    expect(gh.rest.actions.createWorkflowDispatch).toHaveBeenCalledWith({ owner: "dali-lab", repo: "r", workflow_id: "fly-deploy.yml", ref: "main" });
    gh.rest.actions.createWorkflowDispatch.mockRejectedValue(notFound());
    expect(await dispatchDeploy("r")).toBe(false);
  });
});

describe("withPermission", () => {
  it("passes other errors through untouched", async () => {
    const err = Object.assign(new Error("Server Error"), { status: 500 });
    await expect(withPermission("X", async () => Promise.reject(err))).rejects.toBe(err);
  });
});
