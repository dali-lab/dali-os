import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { paginate, logError } = vi.hoisted(() => ({ paginate: vi.fn(), logError: vi.fn() }));
vi.mock("~/lib/github", () => ({ githubAppClient: () => ({ paginate, rest: { pulls: { list: "list" } } }) }));
vi.mock("~/lib/log.server", () => ({ logError }));

import { openPullNumbers, previewRepo, pullUrl } from "../open-prs.server";

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.INFRA_PREVIEW_REPO;
  process.env.GITHUB_ORG = "dali-lab";
});
afterEach(() => {
  delete process.env.GITHUB_ORG;
});

describe("open pull requests", () => {
  it("lists open pull request numbers from the lab's repo", async () => {
    paginate.mockResolvedValue([{ number: 5 }, { number: 9 }]);
    expect(await openPullNumbers()).toEqual([5, 9]);
    expect(paginate).toHaveBeenCalledWith("list", { owner: "dali-lab", repo: "dali-os", state: "open", per_page: 100 });
  });

  it("prefers an explicit repo and builds links to its pull requests", () => {
    process.env.INFRA_PREVIEW_REPO = "acme/site";
    expect(previewRepo()).toEqual({ owner: "acme", repo: "site" });
    expect(pullUrl(7)).toBe("https://github.com/acme/site/pull/7");
  });

  it("is unknown, not empty, when GitHub can't be asked", async () => {
    paginate.mockRejectedValue(new Error("boom"));
    expect(await openPullNumbers()).toBeNull();
    expect(logError).toHaveBeenCalled();
    delete process.env.GITHUB_ORG;
    expect(await openPullNumbers()).toBeNull();
    expect(pullUrl(1)).toBeNull();
  });
});
