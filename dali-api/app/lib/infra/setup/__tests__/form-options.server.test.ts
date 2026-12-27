import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ project: { findUnique: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/infra/provision.server", () => ({ listProvisionTargets: vi.fn(async () => ({ neonOrgs: ["org-1"], flyOrgs: ["trail", "dali-lab-48"] })) }));
vi.mock("../steps.server", () => ({ rosterCount: vi.fn(async () => 5) }));

import { getSetupFormOptions, suggestName } from "../form-options.server";

const project = {
  name: "Trail Conditions Map!",
  neonProjectIds: [],
  flyAppNames: [],
  flyWholeOrg: false,
  flyOrgSlug: null,
  repoUrls: [],
  githubTeamSlug: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.GITHUB_ORG = "dali-lab";
});

describe("suggestName", () => {
  it("makes a Fly-safe slug", () => {
    expect(suggestName("Trail Conditions Map!")).toBe("trail-conditions-map");
    expect(suggestName("  --DALI  OS--  ")).toBe("dali-os");
  });
});

describe("getSetupFormOptions", () => {
  it("offers the lab's orgs, a suggested name and the roster size for a bare project", async () => {
    db.project.findUnique.mockResolvedValue(project);
    expect(await getSetupFormOptions("p1")).toEqual({
      neonOrgs: ["org-1"],
      flyOrgs: ["trail", "dali-lab-48"],
      existing: { database: false, app: false, repo: false },
      suggestedName: "trail-conditions-map",
      rosterCount: 5,
      githubTeamSlug: null,
      githubOrg: "dali-lab",
    });
  });

  it("marks parts the project already has and pins the Fly org it is linked to", async () => {
    db.project.findUnique.mockResolvedValue({ ...project, neonProjectIds: ["n"], flyOrgSlug: "trail", flyWholeOrg: true, repoUrls: ["https://github.com/dali-lab/x"] });
    const out = await getSetupFormOptions("p1");
    expect(out!.existing).toEqual({ database: true, app: true, repo: true });
    expect(out!.flyOrgs).toEqual(["trail"]);
  });

  it("returns null for an unknown project", async () => {
    db.project.findUnique.mockResolvedValue(null);
    expect(await getSetupFormOptions("nope")).toBeNull();
  });
});
