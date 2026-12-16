import { beforeEach, describe, expect, it, vi } from "vitest";

const { neonMock, prismaMock, rosters, term, logAudit, logError } = vi.hoisted(() => ({
  neonMock: {
    listOrgMembers: vi.fn(),
    listOrgInvitationEmails: vi.fn(),
    inviteOrgCollaborators: vi.fn(),
    listProjectGrants: vi.fn(),
    grantProjectAccess: vi.fn(),
    revokeProjectAccess: vi.fn(),
    neonConfigured: vi.fn(),
    listEndpoints: vi.fn(),
  },
  prismaMock: { projectAssignment: { findMany: vi.fn() }, project: { findFirst: vi.fn() } },
  rosters: vi.fn(),
  term: vi.fn(),
  logAudit: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("../neon.server", () => neonMock);
vi.mock("../vault-read.server", () => ({ loadVaultRosters: rosters }));
vi.mock("~/lib/roles", () => ({ currentTerm: term }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: logAudit }));
vi.mock("~/lib/log.server", () => ({ logError }));

import { syncProjectNeonAccess } from "../neon-access.server";

const project = { id: "p1", neonOrgId: "org", neonProjectIds: ["np-1"] };
const person = (email: string | null) => ({ userId: email ?? "x", name: "X", email });

beforeEach(() => {
  vi.resetAllMocks();
  term.mockResolvedValue({ id: "t27w" });
  rosters.mockResolvedValue(new Map([["p1", [person("ada@example.edu"), person("lynn@example.edu"), person(null)]]]));
  prismaMock.projectAssignment.findMany.mockResolvedValue([{ user: { daliEmail: "Alan@Example.edu" } }, { user: { daliEmail: null } }]);
  neonMock.listOrgMembers.mockResolvedValue([{ email: "ada@example.edu", role: "collaborator" }]);
  neonMock.listOrgInvitationEmails.mockResolvedValue([]);
  neonMock.listProjectGrants.mockResolvedValue([]);
  neonMock.inviteOrgCollaborators.mockResolvedValue(undefined);
  neonMock.grantProjectAccess.mockResolvedValue(undefined);
  neonMock.revokeProjectAccess.mockResolvedValue(undefined);
});

describe("syncProjectNeonAccess refusals", () => {
  const untouched = () => {
    expect(neonMock.listProjectGrants).not.toHaveBeenCalled();
    expect(neonMock.inviteOrgCollaborators).not.toHaveBeenCalled();
    expect(neonMock.grantProjectAccess).not.toHaveBeenCalled();
    expect(neonMock.revokeProjectAccess).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  };

  it("grants nothing on a protected Neon project and counts it as failed", async () => {
    process.env.INFRA_PROTECTED_NEON_PROJECTS = "np-1";
    try {
      const r = await syncProjectNeonAccess(project);
      expect(r).toMatchObject({ invited: 0, granted: 0, revoked: 0, failed: 1, payload: { grants: {} } });
      untouched();
      expect(logError).toHaveBeenCalledWith("infra.neon.access.refused", expect.anything(), { projectId: "p1", neonProjectId: "np-1" });
    } finally {
      delete process.env.INFRA_PROTECTED_NEON_PROJECTS;
    }
  });

  it("grants nothing on the Neon project this app's own database runs in", async () => {
    const saved = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://u:p@ep-own-1-pooler.us-east-2.aws.neon.tech/dali";
    neonMock.neonConfigured.mockReturnValue(true);
    neonMock.listEndpoints.mockResolvedValue([{ id: "ep-own-1" }]);
    try {
      expect(await syncProjectNeonAccess(project)).toMatchObject({ granted: 0, failed: 1 });
      untouched();
    } finally {
      if (saved === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = saved;
    }
  });

  it("grants nothing on a database another project also claims", async () => {
    prismaMock.project.findFirst.mockResolvedValue({ name: "Atlas", neonProjectIds: ["np-1"], flyAppNames: [] });
    expect(await syncProjectNeonAccess(project)).toMatchObject({ granted: 0, failed: 1 });
    untouched();
  });

  it("still syncs the project's other databases", async () => {
    process.env.INFRA_PROTECTED_NEON_PROJECTS = "np-1";
    try {
      const r = await syncProjectNeonAccess({ ...project, neonProjectIds: ["np-1", "np-2"] });
      expect(neonMock.grantProjectAccess.mock.calls.every(([id]) => id === "np-2")).toBe(true);
      expect(r).toMatchObject({ granted: 2, failed: 1 });
    } finally {
      delete process.env.INFRA_PROTECTED_NEON_PROJECTS;
    }
  });
});

describe("syncProjectNeonAccess", () => {
  it("invites staffed people who aren't in the org and grants everyone staffed", async () => {
    const r = await syncProjectNeonAccess(project);
    expect(neonMock.inviteOrgCollaborators).toHaveBeenCalledWith("org", ["lynn@example.edu"]);
    expect(neonMock.grantProjectAccess.mock.calls).toEqual([["np-1", "ada@example.edu"], ["np-1", "lynn@example.edu"]]);
    expect(r).toMatchObject({ invited: 1, granted: 2, revoked: 0, failed: 0 });
    expect(r.payload).toEqual({ grants: { "np-1": ["ada@example.edu", "lynn@example.edu"] } });
  });

  it("only looks at past terms when deciding who left", async () => {
    await syncProjectNeonAccess(project);
    expect(prismaMock.projectAssignment.findMany.mock.calls[0][0].where).toEqual({ projectId: "p1", termId: { not: "t27w" } });
  });

  it("revokes grants held by people who left the team", async () => {
    neonMock.listProjectGrants.mockResolvedValue([
      { id: "perm-a", email: "ada@example.edu" },
      { id: "perm-b", email: "alan@example.edu" },
      { id: "perm-s", email: "systems@example.edu" },
    ]);
    const r = await syncProjectNeonAccess(project);
    expect(neonMock.revokeProjectAccess.mock.calls).toEqual([["np-1", "perm-b"]]);
    expect(r.revoked).toBe(1);
    expect(r.payload.grants["np-1"].sort()).toEqual(["ada@example.edu", "lynn@example.edu", "systems@example.edu"]);
  });

  it("is idempotent: a second run with everything in place changes nothing", async () => {
    neonMock.listOrgMembers.mockResolvedValue([
      { email: "ada@example.edu", role: "collaborator" },
      { email: "lynn@example.edu", role: "collaborator" },
    ]);
    neonMock.listProjectGrants.mockResolvedValue([
      { id: "1", email: "ada@example.edu" },
      { id: "2", email: "lynn@example.edu" },
    ]);
    const r = await syncProjectNeonAccess(project);
    expect(r).toMatchObject({ invited: 0, granted: 0, revoked: 0 });
    expect(neonMock.inviteOrgCollaborators).not.toHaveBeenCalled();
    expect(neonMock.grantProjectAccess).not.toHaveBeenCalled();
    expect(neonMock.revokeProjectAccess).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("invites each person once across several databases", async () => {
    await syncProjectNeonAccess({ ...project, neonProjectIds: ["np-1", "np-2"] });
    expect(neonMock.inviteOrgCollaborators).toHaveBeenCalledTimes(1);
    expect(neonMock.grantProjectAccess).toHaveBeenCalledTimes(4);
  });

  it("reads the org once for several projects sharing a cache", async () => {
    const cache = new Map();
    await syncProjectNeonAccess(project, cache);
    await syncProjectNeonAccess(project, cache);
    expect(neonMock.listOrgMembers).toHaveBeenCalledTimes(1);
  });

  it("audits what changed, per database", async () => {
    await syncProjectNeonAccess(project);
    expect(logAudit).toHaveBeenCalledWith({
      action: "infra.neon.access",
      userId: null,
      targetId: "np-1",
      metadata: { projectId: "p1", invited: ["lynn@example.edu"], granted: ["ada@example.edu", "lynn@example.edu"], revoked: [] },
    });
  });

  it("counts a failed grant, logs it without the email, and keeps going", async () => {
    neonMock.grantProjectAccess.mockRejectedValueOnce(new Error("no account yet")).mockResolvedValue(undefined);
    const r = await syncProjectNeonAccess(project);
    expect(r).toMatchObject({ granted: 1, failed: 1 });
    expect(r.payload.grants["np-1"]).toEqual(["lynn@example.edu"]);
    expect(logError).toHaveBeenCalledWith("infra.neon.access.grant", expect.any(Error), { projectId: "p1" });
  });

  it("does not remember invitations that failed, so the next run retries", async () => {
    neonMock.inviteOrgCollaborators.mockRejectedValue(new Error("down"));
    const r = await syncProjectNeonAccess(project);
    expect(r.invited).toBe(0);
    expect(r.failed).toBe(1);
  });

  it("stops at the per-run batch of changes", async () => {
    rosters.mockResolvedValue(new Map([["p1", Array.from({ length: 30 }, (_, i) => person(`s${i}@example.edu`))]]));
    neonMock.listOrgMembers.mockResolvedValue(Array.from({ length: 30 }, (_, i) => ({ email: `s${i}@example.edu`, role: "collaborator" })));
    const r = await syncProjectNeonAccess(project);
    expect(r.granted).toBe(20);
  });
});
