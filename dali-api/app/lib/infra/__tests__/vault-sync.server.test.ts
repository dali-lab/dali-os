import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, vw, refresh, rosters, logError } = vi.hoisted(() => ({
  prismaMock: { project: { findUnique: vi.fn(), update: vi.fn() } },
  vw: {
    getVaultInventory: vi.fn(),
    syncGroup: vi.fn(),
    setGroupExternalId: vi.fn(),
    memberAction: vi.fn(),
    findGroupByExternalId: vi.fn(),
    VaultwardenError: class extends Error {},
  },
  refresh: vi.fn(),
  rosters: vi.fn(),
  logError: vi.fn(),
}));
vi.mock("~/lib/log.server", () => ({ logError }));
vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/jobs/infra-snapshot.server", () => ({ refreshVaultSnapshot: refresh }));
vi.mock("../vaultwarden.server", () => vw);
vi.mock("../vault-read.server", () => ({ loadVaultRosters: rosters }));

import { createProjectVaultGroup, removeFromProjectVault, syncProjectVault } from "../vault-sync.server";

const inventory = (externalId: string | null) => ({
  orgId: "org",
  members: [
    { id: "m1", email: "ada@example.edu", name: null, status: 2, type: 2, twoFactorEnabled: true },
    { id: "m2", email: "alan@example.edu", name: null, status: 2, type: 2, twoFactorEnabled: true },
  ],
  groups: [{ id: "g1", name: "Ultrasound", externalId, memberIds: ["m1", "m2"], collectionIds: ["c1"] }],
  collections: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  refresh.mockResolvedValue(true);
  vw.memberAction.mockResolvedValue(undefined);
  prismaMock.project.findUnique.mockResolvedValue({ id: "p1", name: "Ultrasound", vaultwardenGroupId: "g1" });
  rosters.mockResolvedValue(
    new Map([
      [
        "p1",
        [
          { userId: "u1", name: "Ada", email: "ada@example.edu" },
          { userId: "u2", name: "Grace", email: "grace@example.edu" },
          { userId: "u3", name: "Mary", email: null },
        ],
      ],
    ]),
  );
});

describe("syncProjectVault", () => {
  it("adds staffed people and keeps current members", async () => {
    vw.getVaultInventory.mockResolvedValue(inventory("dali-project:p1"));
    expect(await syncProjectVault("p1")).toEqual({ added: 1, removed: 0, noEmail: 1 });
    const call = vw.syncGroup.mock.calls[0][0];
    expect(call).toMatchObject({ externalId: "dali-project:p1", name: "Ultrasound" });
    expect([...call.emails].sort()).toEqual(["ada@example.edu", "alan@example.edu", "grace@example.edu"]);
    expect(vw.setGroupExternalId).not.toHaveBeenCalled();
    expect(vw.memberAction).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it("revokes again anyone the import restored", async () => {
    const inv = inventory("dali-project:p1");
    inv.members[1] = { ...inv.members[1], status: -1 };
    inv.members.push({ id: "m3", email: "grace@example.edu", name: null, status: -1, type: 2, twoFactorEnabled: true });
    vw.getVaultInventory.mockResolvedValue(inv);
    await syncProjectVault("p1");
    expect(vw.memberAction.mock.calls).toEqual([
      ["m2", "revoke"],
      ["m3", "revoke"],
    ]);
    expect(vw.syncGroup.mock.invocationCallOrder[0]).toBeLessThan(vw.memberAction.mock.invocationCallOrder[0]);
  });

  it("fails loudly, naming who, when a re-revoke fails", async () => {
    const inv = inventory("dali-project:p1");
    inv.members[1] = { ...inv.members[1], status: -1 };
    vw.getVaultInventory.mockResolvedValue(inv);
    vw.memberAction.mockRejectedValue(new Error("403"));
    await expect(syncProjectVault("p1")).rejects.toThrow("alan@example.edu");
    expect(logError).toHaveBeenCalledWith("infra.vault.rerevoke", expect.any(Error), { projectId: "p1", memberId: "m2" });
  });

  it("logs a failed snapshot refresh instead of failing the sync", async () => {
    vw.getVaultInventory.mockResolvedValue(inventory("dali-project:p1"));
    refresh.mockRejectedValue(new Error("db down"));
    await expect(syncProjectVault("p1")).resolves.toMatchObject({ added: 1 });
    expect(logError).toHaveBeenCalledWith("infra.vault.refresh", expect.any(Error), { projectId: "p1" });
  });
});

describe("removeFromProjectVault", () => {
  it("drops only that person and adds nobody", async () => {
    vw.getVaultInventory.mockResolvedValue(inventory("dali-project:p1"));
    expect(await removeFromProjectVault("p1", ["Alan@example.edu"])).toEqual({ added: 0, removed: 1, noEmail: 1 });
    expect(vw.syncGroup.mock.calls[0][0].emails).toEqual(["ada@example.edu"]);
  });

  it("still revokes again a revoked member who stays", async () => {
    const inv = inventory("dali-project:p1");
    inv.members[0] = { ...inv.members[0], status: -1 };
    vw.getVaultInventory.mockResolvedValue(inv);
    await removeFromProjectVault("p1", ["alan@example.edu"]);
    expect(vw.memberAction.mock.calls).toEqual([["m1", "revoke"]]);
  });
});

describe("syncProjectVault external ids", () => {
  it("stamps an external id on a hand-made group before importing", async () => {
    vw.getVaultInventory.mockResolvedValue(inventory(null));
    await syncProjectVault("p1");
    expect(vw.setGroupExternalId).toHaveBeenCalledWith("g1", "dali-project:p1");
    expect(vw.syncGroup.mock.calls[0][0].externalId).toBe("dali-project:p1");
    expect(vw.setGroupExternalId.mock.invocationCallOrder[0]).toBeLessThan(vw.syncGroup.mock.invocationCallOrder[0]);
  });

  it("keeps a group's existing external id", async () => {
    vw.getVaultInventory.mockResolvedValue(inventory("from-another-tool"));
    await syncProjectVault("p1");
    expect(vw.syncGroup.mock.calls[0][0].externalId).toBe("from-another-tool");
  });

  it("refuses a project with no linked group", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ id: "p1", vaultwardenGroupId: null });
    await expect(syncProjectVault("p1")).rejects.toThrow("No Vaultwarden group is linked");
    expect(vw.syncGroup).not.toHaveBeenCalled();
  });

  it("refuses when the linked group is gone", async () => {
    vw.getVaultInventory.mockResolvedValue({ ...inventory(null), groups: [] });
    await expect(syncProjectVault("p1")).rejects.toThrow("no longer exists");
  });
});

describe("createProjectVaultGroup", () => {
  it("creates an empty group first, then links it and adds the staffed people", async () => {
    vw.findGroupByExternalId.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "g1", name: "Ultrasound" });
    vw.getVaultInventory.mockResolvedValue({ ...inventory("dali-project:p1"), members: [], groups: [{ id: "g1", name: "Ultrasound", externalId: "dali-project:p1", memberIds: [], collectionIds: [] }] });
    expect(await createProjectVaultGroup("p1")).toBe("g1");
    expect(vw.syncGroup.mock.calls[0][0]).toEqual({ externalId: "dali-project:p1", name: "Ultrasound", emails: [] });
    expect(prismaMock.project.update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { vaultwardenGroupId: "g1" } });
    expect([...vw.syncGroup.mock.calls[1][0].emails].sort()).toEqual(["ada@example.edu", "grace@example.edu"]);
  });

  it("reuses a group that already carries the project's external id without emptying it", async () => {
    vw.findGroupByExternalId.mockResolvedValue({ id: "g1", name: "Ultrasound" });
    vw.getVaultInventory.mockResolvedValue(inventory("dali-project:p1"));
    await createProjectVaultGroup("p1");
    expect(vw.syncGroup).toHaveBeenCalledTimes(1);
    expect(vw.syncGroup.mock.calls[0][0].emails).toContain("alan@example.edu");
  });

  it("invites nobody when the group didn't appear", async () => {
    vw.findGroupByExternalId.mockResolvedValue(null);
    await expect(createProjectVaultGroup("p1")).rejects.toThrow("ORG_GROUPS_ENABLED");
    expect(vw.syncGroup).toHaveBeenCalledTimes(1);
    expect(vw.syncGroup.mock.calls[0][0].emails).toEqual([]);
    expect(prismaMock.project.update).not.toHaveBeenCalled();
  });
});
