import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, audit, refresh, createGroup } = vi.hoisted(() => ({
  prismaMock: { project: { update: vi.fn(), findFirst: vi.fn() } },
  audit: vi.fn(),
  refresh: vi.fn(),
  createGroup: vi.fn(),
}));
vi.mock("../vault-sync.server", () => ({ createProjectVaultGroup: createGroup }));
vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: audit }));
vi.mock("~/jobs/infra-snapshot.server", () => ({ refreshProjectInfra: refresh }));
vi.mock("../crypto.server", () => ({ encryptSecret: (s: string) => `enc:${s}`, decryptSecret: vi.fn() }));

import { saveInfraConfig } from "../config-save.server";

const request = new Request("http://localhost/x");

function form(entries: [string, string][]) {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
}

beforeEach(() => vi.clearAllMocks());

describe("saveInfraConfig", () => {
  it("saves, refreshes, and audits without token values", async () => {
    await saveInfraConfig({
      userId: "u1",
      projectId: "p1",
      request,
      canLinkVault: true,
      form: form([["flyOrgSlug", "dali-os"], ["flyAppNames", "web"], ["neonOrgId", "org-1"], ["neonProjectIds", "np-a"], ["infraEnabled", "on"]]),
    });
    expect(prismaMock.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: {
        flyOrgSlug: "dali-os",
        flyAppNames: ["web"],
        neonOrgId: "org-1",
        neonProjectIds: ["np-a"],
        flyWholeOrg: false,
        infraEnabled: true,
      },
    });
    expect(refresh).toHaveBeenCalledWith("p1");
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "infra.config",
      targetId: "p1",
      metadata: { flyAppNames: ["web"], flyWholeOrg: false, setFlyReadToken: false },
    });
  });

  it("saves the whole-org flag", async () => {
    await saveInfraConfig({
      userId: "u1",
      projectId: "p1",
      request,
      canLinkVault: true,
      form: form([["flyOrgSlug", "ultrasound"], ["flyWholeOrg", "on"]]),
    });
    expect(prismaMock.project.update.mock.calls[0][0].data.flyWholeOrg).toBe(true);
    expect(audit.mock.calls[0][0].metadata.flyWholeOrg).toBe(true);
  });

  it("never copies tokens from another project in the org", async () => {
    await saveInfraConfig({ userId: "u1", projectId: "p1", request, canLinkVault: true, form: form([["flyOrgSlug", "dali-os"]]) });
    expect(prismaMock.project.update.mock.calls[0][0].data).not.toHaveProperty("flyReadTokenEnc");
  });

  it("audits a typed token without its value or ciphertext", async () => {
    await saveInfraConfig({
      userId: "u1",
      projectId: "p1",
      request,
      canLinkVault: true,
      form: form([["flyOrgSlug", "dali-os"], ["flyWriteToken", "FlyV1 secret"]]),
    });
    const meta = audit.mock.calls[0][0].metadata;
    expect(meta.setFlyWriteToken).toBe(true);
    expect(JSON.stringify(meta)).not.toContain("secret");
    expect(prismaMock.project.update.mock.calls[0][0].data.flyWriteTokenEnc).toBe("enc:FlyV1 secret");
  });
});

describe("saveInfraConfig Vaultwarden group", () => {
  it("links a chosen group", async () => {
    await saveInfraConfig({ userId: "u1", projectId: "p1", request, canLinkVault: true, form: form([["vaultwardenGroupId", "g1"]]) });
    expect(prismaMock.project.update.mock.calls[0][0].data.vaultwardenGroupId).toBe("g1");
    expect(createGroup).not.toHaveBeenCalled();
  });

  it("unlinks with None", async () => {
    await saveInfraConfig({ userId: "u1", projectId: "p1", request, canLinkVault: true, form: form([["vaultwardenGroupId", ""]]) });
    expect(prismaMock.project.update.mock.calls[0][0].data.vaultwardenGroupId).toBeNull();
  });

  it("leaves the link alone when the form has no picker", async () => {
    await saveInfraConfig({ userId: "u1", projectId: "p1", request, canLinkVault: true, form: form([["neonOrgId", "o"]]) });
    expect(prismaMock.project.update.mock.calls[0][0].data).not.toHaveProperty("vaultwardenGroupId");
  });

  it("refuses a group another project already links, saving nothing", async () => {
    prismaMock.project.findFirst.mockResolvedValue({ name: "Atlas" });
    const out = await saveInfraConfig({ userId: "u1", projectId: "p1", request, canLinkVault: true, form: form([["vaultwardenGroupId", "g1"]]) });
    expect(out).toEqual({ ok: false, error: "That Vaultwarden group is already linked to Atlas." });
    expect(prismaMock.project.findFirst).toHaveBeenCalledWith({
      where: { vaultwardenGroupId: "g1", id: { not: "p1" } },
      select: { name: true },
    });
    expect(prismaMock.project.update).not.toHaveBeenCalled();
  });

  it.each([["g1"], [""], ["__new__"]])("leaves the link alone when the saver can't link groups (%j)", async (value) => {
    const out = await saveInfraConfig({
      userId: "u1",
      projectId: "p1",
      request,
      canLinkVault: false,
      form: form([["vaultwardenGroupId", value], ["neonOrgId", "o"]]),
    });
    expect(out).toEqual({ ok: true });
    const data = prismaMock.project.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("vaultwardenGroupId");
    expect(data.neonOrgId).toBe("o");
    expect(createGroup).not.toHaveBeenCalled();
    expect(audit.mock.calls[0][0].metadata.vaultwardenGroupId).toBeNull();
  });

  it("creates a group for the project instead of storing the placeholder", async () => {
    createGroup.mockResolvedValue("g-new");
    const out = await saveInfraConfig({ userId: "u1", projectId: "p1", request, canLinkVault: true, form: form([["vaultwardenGroupId", "__new__"]]) });
    expect(out).toEqual({ ok: true });
    expect(prismaMock.project.update.mock.calls[0][0].data).not.toHaveProperty("vaultwardenGroupId");
    expect(createGroup).toHaveBeenCalledWith("p1");
    expect(audit.mock.calls[0][0].metadata.vaultwardenGroupId).toBe("__new__");
  });

  it("saves the rest and reports a group that couldn't be created", async () => {
    createGroup.mockRejectedValue(new Error("groups are disabled"));
    const out = await saveInfraConfig({
      userId: "u1",
      projectId: "p1",
      request,
      canLinkVault: true,
      form: form([["vaultwardenGroupId", "__new__"], ["neonOrgId", "o"]]),
    });
    expect(out).toEqual({ ok: false, error: "Saved, but the Vaultwarden group wasn't created: groups are disabled" });
    expect(prismaMock.project.update.mock.calls[0][0].data.neonOrgId).toBe("o");
  });
});
