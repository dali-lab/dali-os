import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => new Response(null, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn(), getUserRoles: vi.fn(async () => ({ isCore: true })) }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn(async () => true) }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: { project: { update: vi.fn() } } }));
vi.mock("~/lib/infra/project-infra.server", () => ({ getProjectInfraCreds: vi.fn() }));
vi.mock("~/lib/infra/fly.server", () => ({}));
vi.mock("~/lib/infra/neon.server", () => ({}));
vi.mock("~/lib/infra/vaultwarden.server", () => ({
  getVaultInventory: vi.fn(),
  memberAction: vi.fn(),
  setGroupCollections: vi.fn(),
}));
vi.mock("~/lib/infra/vault-sync.server", () => ({ syncProjectVault: vi.fn(), removeFromProjectVault: vi.fn() }));
vi.mock("~/jobs/infra-snapshot.server", () => ({ refreshVaultSnapshot: vi.fn(async () => true) }));
vi.mock("~/lib/log.server", () => ({ logError: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { isAdmin, isCore } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { getProjectInfraCreds } from "~/lib/infra/project-infra.server";
import * as vw from "~/lib/infra/vaultwarden.server";
import { removeFromProjectVault, syncProjectVault } from "~/lib/infra/vault-sync.server";
import { refreshVaultSnapshot } from "~/jobs/infra-snapshot.server";
import { logError } from "~/lib/log.server";
import { action } from "~/admin/routes/api.infra.action";

const post = (body: Record<string, unknown>) =>
  action({
    request: new Request("http://x/api/infra/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: {},
    context: {},
  } as never) as Promise<Response>;

const group = {
  id: "g1",
  name: "Ultrasound",
  externalId: "dali-project:p1",
  memberIds: ["m1", "m-owner", "m-admin"],
  collectionIds: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isAdmin).mockResolvedValue(false);
  vi.mocked(getProjectInfraCreds).mockResolvedValue({ projectId: "p1", vaultwardenGroupId: "g1" } as never);
  vi.mocked(vw.getVaultInventory).mockResolvedValue({
    orgId: "org",
    groups: [group, { ...group, id: "g2", memberIds: ["m9"] }],
    members: [
      { id: "m1", email: "ada@example.edu", name: null, status: 2, type: 2, twoFactorEnabled: true },
      { id: "m-owner", email: "owner@example.edu", name: null, status: 2, type: 0, twoFactorEnabled: true },
      { id: "m-admin", email: "admin@example.edu", name: null, status: 2, type: 1, twoFactorEnabled: true },
    ],
    collections: [{ id: "c1", externalId: null, itemCount: 0, recentUses: null }],
  });
  vi.mocked(syncProjectVault).mockResolvedValue({ added: 1, removed: 0, noEmail: 0 });
  vi.mocked(removeFromProjectVault).mockResolvedValue({ added: 0, removed: 1, noEmail: 0 });
});

describe("vault.sync", () => {
  it("syncs for Core and audits the result", async () => {
    const res = await post({ intent: "vault.sync", projectId: "p1" });
    expect(await res.json()).toEqual({ ok: true, added: 1, removed: 0, noEmail: 0 });
    expect(syncProjectVault).toHaveBeenCalledWith("p1");
    expect(removeFromProjectVault).not.toHaveBeenCalled();
    expect(vi.mocked(logAuditEvent).mock.calls[0][0]).toMatchObject({ action: "infra.vault.sync", targetId: "g1" });
  });

  it("refuses non-Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await post({ intent: "vault.sync", projectId: "p1" })).status).toBe(403);
  });

  it("returns a Vaultwarden failure with its own plain message", async () => {
    const err = Object.assign(new Error("Groups need ORG_GROUPS_ENABLED."), { name: "VaultwardenError" });
    vi.mocked(syncProjectVault).mockRejectedValue(err);
    const res = await post({ intent: "vault.sync", projectId: "p1" });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Groups need ORG_GROUPS_ENABLED." });
  });

  it("keeps raw provider text out of the response and in the log", async () => {
    const err = new Error("Vaultwarden 500 on /api/organizations/x: {secret}");
    vi.mocked(syncProjectVault).mockRejectedValue(err);
    const res = await post({ intent: "vault.sync", projectId: "p1" });
    expect(await res.json()).toEqual({ error: "Something went wrong. Try again." });
    expect(logError).toHaveBeenCalledWith("infra.action", err, { intent: "vault.sync", projectId: "p1" });
  });
});

describe("vault.remove", () => {
  it("removes without adding anyone and audits who", async () => {
    const res = await post({ intent: "vault.remove", projectId: "p1", emails: ["alan@example.edu"] });
    expect(await res.json()).toEqual({ ok: true, added: 0, removed: 1, noEmail: 0 });
    expect(removeFromProjectVault).toHaveBeenCalledWith("p1", ["alan@example.edu"]);
    expect(syncProjectVault).not.toHaveBeenCalled();
    expect(vi.mocked(logAuditEvent).mock.calls[0][0]).toMatchObject({
      action: "infra.vault.remove",
      targetId: "g1",
      metadata: expect.objectContaining({ removedEmails: ["alan@example.edu"] }),
    });
  });

  it.each([[["nope"]], [[]]])("rejects %j", async (emails) => {
    expect((await post({ intent: "vault.remove", projectId: "p1", emails })).status).toBe(400);
    expect(removeFromProjectVault).not.toHaveBeenCalled();
  });

  it("refuses non-Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await post({ intent: "vault.remove", projectId: "p1", emails: ["alan@example.edu"] })).status).toBe(403);
  });
});

describe("vault.member", () => {
  it("acts on a member of the project's group", async () => {
    const res = await post({ intent: "vault.member", projectId: "p1", memberId: "m1", action: "revoke" });
    expect(await res.json()).toEqual({ ok: true });
    expect(vw.memberAction).toHaveBeenCalledWith("m1", "revoke");
  });

  it("refuses a member of another group", async () => {
    expect((await post({ intent: "vault.member", projectId: "p1", memberId: "m9", action: "revoke" })).status).toBe(400);
    expect(vw.memberAction).not.toHaveBeenCalled();
  });

  it.each(["revoke", "restore", "reinvite"])("refuses to %s an org owner or admin", async (action) => {
    for (const memberId of ["m-owner", "m-admin"]) {
      const res = await post({ intent: "vault.member", projectId: "p1", memberId, action });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Owners and admins are managed in Vaultwarden." });
    }
    expect(vw.memberAction).not.toHaveBeenCalled();
  });

  it("logs a failed snapshot refresh but still succeeds", async () => {
    vi.mocked(refreshVaultSnapshot).mockRejectedValue(new Error("db down"));
    const res = await post({ intent: "vault.member", projectId: "p1", memberId: "m1", action: "reinvite" });
    expect(await res.json()).toEqual({ ok: true });
    expect(logError).toHaveBeenCalledWith("infra.vault.refresh", expect.any(Error), { projectId: "p1" });
  });

  it("refuses a project with no linked group", async () => {
    vi.mocked(getProjectInfraCreds).mockResolvedValue({ projectId: "p1", vaultwardenGroupId: null } as never);
    expect((await post({ intent: "vault.member", projectId: "p1", memberId: "m1", action: "restore" })).status).toBe(400);
  });
});

describe("vault.collections", () => {
  it("sets the group's collections", async () => {
    await post({ intent: "vault.collections", projectId: "p1", collectionIds: ["c1"] });
    expect(vw.setGroupCollections).toHaveBeenCalledWith("g1", ["c1"]);
  });

  it("refuses an unknown collection", async () => {
    expect((await post({ intent: "vault.collections", projectId: "p1", collectionIds: ["nope"] })).status).toBe(400);
    expect(vw.setGroupCollections).not.toHaveBeenCalled();
  });
});
