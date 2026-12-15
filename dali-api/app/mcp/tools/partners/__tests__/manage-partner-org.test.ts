import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn() };
});
vi.mock("~/partners/lib/partner-org-records.server", () => ({
  createPartnerOrg: vi.fn(),
  updatePartnerOrg: vi.fn().mockResolvedValue(true),
  mergePartnerOrgs: vi.fn(),
  deletePartnerOrg: vi.fn(),
}));
// Stub the registry so the BY_NAME map side-effect doesn't pull in every
// tool module. We only need the error classes here.
vi.mock("~/mcp/registry", () => {
  class McpError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "McpError";
      this.status = status;
    }
  }
  class McpForbiddenError extends McpError {
    constructor(message = "Forbidden") { super(message, 403); this.name = "McpForbiddenError"; }
  }
  class McpNotFoundError extends McpError {
    constructor(message = "Not found") { super(message, 404); this.name = "McpNotFoundError"; }
  }
  class McpInvalidError extends McpError {
    constructor(message = "Invalid params") { super(message, 400); this.name = "McpInvalidError"; }
  }
  function requireForAction(action: string, args: Record<string, unknown>, spec: Record<string, string[]>) {
    const required = spec[action];
    if (!required) throw new McpInvalidError(`Unknown action '${action}'. Expected one of: ${Object.keys(spec).join(", ")}`);
    const missing = required.filter((k) => args[k] === undefined || args[k] === null);
    if (missing.length) throw new McpInvalidError(`action '${action}' requires: ${missing.join(", ")}`);
  }
  return { McpError, McpForbiddenError, McpNotFoundError, McpInvalidError, requireForAction, REGISTRY_TOOLS: [], findRegistryTool: () => undefined, registryToolDefs: () => [] };
});

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import {
  createPartnerOrg,
  deletePartnerOrg,
  mergePartnerOrgs,
  updatePartnerOrg,
} from "~/partners/lib/partner-org-records.server";
import { runManagePartnerOrg, MANAGE_PARTNER_ORG_TOOL } from "../manage-partner-org";

const mockPrisma = prisma as unknown as {
  partnerOrg: {
    create: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  partnerMembership: {
    count?: ReturnType<typeof vi.fn>;
    findFirst?: ReturnType<typeof vi.fn>;
    findMany?: ReturnType<typeof vi.fn>;
  };
  projectPartner: { count?: ReturnType<typeof vi.fn>; findMany?: ReturnType<typeof vi.fn> };
  partnerApplication: { count: ReturnType<typeof vi.fn> };
  partnerInvite: {
    count: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
  };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("manage_partner_org", () => {
  it("requires mcp:write scope", () => {
    expect(MANAGE_PARTNER_ORG_TOOL.requiredScope).toBe("mcp:write");
  });

  it("rejects non-Core callers", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runManagePartnerOrg("u1", { action: "create", name: "Acme" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("throws for unknown action", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runManagePartnerOrg("u1", { action: "explode" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("creates an org through the owner and returns id + name", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(createPartnerOrg).mockResolvedValue({ id: "org-new", name: "Acme" });
    const out = await runManagePartnerOrg("u1", { action: "create", name: "Acme", website: " acme.com " });
    expect(out).toMatchObject({ id: "org-new", name: "Acme" });
    expect(createPartnerOrg).toHaveBeenCalledWith(
      { name: "Acme", website: "acme.com", isIndividual: false, via: "mcp" },
      { actorUserId: "u1" },
    );
  });

  it("create requires name", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runManagePartnerOrg("u1", { action: "create" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("delete throws when the owner says the org is not empty", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(deletePartnerOrg).mockResolvedValue({ error: "not-empty" });
    await expect(runManagePartnerOrg("u1", { action: "delete", orgId: "org-1" })).rejects.toMatchObject({
      name: "McpInvalidError",
    });
  });

  it("delete returns ok for an empty org", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(deletePartnerOrg).mockResolvedValue({ ok: true });
    const out = await runManagePartnerOrg("u1", { action: "delete", orgId: "org-1" });
    expect(out).toMatchObject({ ok: true });
    expect(deletePartnerOrg).toHaveBeenCalledWith("org-1", { actorUserId: "u1" });
  });

  it("delete returns McpNotFoundError when org doesn't exist", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(deletePartnerOrg).mockResolvedValue({ error: "not-found" });
    await expect(
      runManagePartnerOrg("u1", { action: "delete", orgId: "missing" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  describe("update", () => {
    it("writes the CRM fields and logs OrgUpdated", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      mockPrisma.partnerOrg = {
        create: vi.fn(),
        findUnique: vi.fn().mockResolvedValue({ id: "org-1" }),
        update: vi.fn().mockResolvedValue({}),
        delete: vi.fn(),
      };

      const out = await runManagePartnerOrg("u1", {
        action: "update",
        orgId: "org-1",
        name: "Acme",
        type: "Company",
        tags: ["ai"],
        showcaseConsent: true,
      });
      expect(out).toMatchObject({ ok: true });
      expect(updatePartnerOrg).toHaveBeenCalledWith(
        "org-1",
        expect.objectContaining({ type: "Company", tags: ["ai"], showcaseConsent: true }),
        { actorUserId: "u1" },
      );
    });

    it("rejects an invalid type", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      mockPrisma.partnerOrg = {
        create: vi.fn(),
        findUnique: vi.fn().mockResolvedValue({ id: "org-1" }),
        update: vi.fn(),
        delete: vi.fn(),
      };
      await expect(
        runManagePartnerOrg("u1", { action: "update", orgId: "org-1", name: "Acme", type: "NotAType" }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
    });
  });

  describe("merge_into", () => {
    it("requires a different survivorOrgId", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      await expect(
        runManagePartnerOrg("u1", { action: "merge_into", orgId: "org-1", survivorOrgId: "org-1" }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
    });

    it("merges through the owner as the caller", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(mergePartnerOrgs).mockResolvedValue({ ok: true, survivorOrgId: "org-2" });
      const out = await runManagePartnerOrg("u1", {
        action: "merge_into",
        orgId: "org-1",
        survivorOrgId: "org-2",
      });
      expect(out).toMatchObject({ ok: true, survivorOrgId: "org-2" });
      expect(mergePartnerOrgs).toHaveBeenCalledWith({ orgId: "org-1", survivorOrgId: "org-2" }, { actorUserId: "u1" });
    });

    it("404s naming the organization the owner could not find", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(mergePartnerOrgs).mockResolvedValue({ error: "not-found", missingOrgId: "missing" });
      await expect(
        runManagePartnerOrg("u1", { action: "merge_into", orgId: "org-1", survivorOrgId: "missing" }),
      ).rejects.toMatchObject({ name: "McpNotFoundError", message: expect.stringContaining("missing") });
    });
  });
});
