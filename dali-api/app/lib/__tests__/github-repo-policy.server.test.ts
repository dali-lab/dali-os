import { beforeEach, describe, expect, it } from "vitest";
import {
  allowedRepoOrgs,
  isAllowedRepo,
  isAllowedTeamSlug,
  isProjectMirrorRepo,
  parseGithubRepoUrl,
  repoUrlRule,
} from "../github-repo-policy.server";

const KEYS = ["GITHUB_ORG", "GITHUB_ALLOWED_REPO_ORGS", "GITHUB_PROTECTED_REPOS", "GITHUB_PROTECTED_TEAMS"];

beforeEach(() => {
  for (const k of KEYS) delete process.env[k];
});

describe("allowedRepoOrgs", () => {
  it("defaults to the lab's organization", () => {
    expect(allowedRepoOrgs()).toEqual(["dali-lab"]);
    expect(repoUrlRule()).toBe("Repos must be https://github.com links in dali-lab.");
  });

  it("uses GITHUB_ORG and adds the extra organizations, lowercased and deduplicated", () => {
    process.env.GITHUB_ORG = "Dali-Test";
    process.env.GITHUB_ALLOWED_REPO_ORGS = " Partner-Org, ,dali-test ";
    expect(allowedRepoOrgs()).toEqual(["dali-test", "partner-org"]);
  });
});

describe("parseGithubRepoUrl", () => {
  it.each([
    ["https://github.com/dali-lab/dali-os", "dali-lab/dali-os"],
    ["https://github.com/dali-lab/dali-os.git", "dali-lab/dali-os"],
    [" https://github.com/dali-lab/dali.os_2/ ", "dali-lab/dali.os_2"],
  ])("reads %s", (url, repo) => expect(parseGithubRepoUrl(url)).toBe(repo));

  it.each([
    "dali-lab/dali-os",
    "http://github.com/dali-lab/dali-os",
    "https://github.com.evil.example/dali-lab/dali-os",
    "https://evil.example/dali-lab/dali-os",
    "https://github.com/dali-lab",
    "https://github.com/dali-lab/dali-os/issues/1",
    "https://github.com/dali-lab/..",
    "https://user@github.com/dali-lab/dali-os",
    "https://github.com/dali-lab/dali-os?x=1",
    "git@github.com:dali-lab/dali-os.git",
  ])("refuses %s", (url) => expect(parseGithubRepoUrl(url)).toBeNull());
});

describe("isAllowedRepo", () => {
  it("allows a repo in an allowed organization, whatever the letter case", () => {
    expect(isAllowedRepo("Dali-Lab/Trail-Map")).toBe(true);
  });

  it("refuses another organization, a protected repo and anything that isn't owner/repo", () => {
    process.env.GITHUB_PROTECTED_REPOS = "dali-lab/dali-os, dali-lab/infra";
    expect(isAllowedRepo("someone-else/repo")).toBe(false);
    expect(isAllowedRepo("dali-lab/DALI-OS")).toBe(false);
    expect(isAllowedRepo("dali-lab/a/b")).toBe(false);
    expect(isAllowedRepo("dali-lab/..")).toBe(false);
    expect(isAllowedRepo("dali-lab")).toBe(false);
  });
});

describe("isProjectMirrorRepo", () => {
  it("needs the repo to be allowed and still listed on the project", () => {
    expect(isProjectMirrorRepo("dali-lab/app", ["https://github.com/dali-lab/app.git"])).toBe(true);
    expect(isProjectMirrorRepo("dali-lab/app", ["https://github.com/dali-lab/other"])).toBe(false);
    expect(isProjectMirrorRepo("other/app", ["https://github.com/other/app"])).toBe(false);
  });
});

describe("isAllowedTeamSlug", () => {
  it("allows GitHub's slug characters and refuses the rest", () => {
    expect(isAllowedTeamSlug("trail-map-26w")).toBe(true);
    for (const slug of ["", "Trail", "trail map", "-trail", "trail-", "a/b", "a".repeat(101)]) {
      expect(isAllowedTeamSlug(slug)).toBe(false);
    }
  });

  it("refuses a protected team", () => {
    process.env.GITHUB_PROTECTED_TEAMS = "Owners, core";
    expect(isAllowedTeamSlug("owners")).toBe(false);
    expect(isAllowedTeamSlug("core")).toBe(false);
    expect(isAllowedTeamSlug("core-2")).toBe(true);
  });
});
