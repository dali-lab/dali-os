import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn() };
});
vi.mock("~/partners/lib/partner-org-records.server", () => ({
  addPartnerMember: vi.fn(),
  movePartnerMember: vi.fn(),
  removePartnerMember: vi.fn(),
  setPartnerMemberRole: vi.fn(),
  updatePartnerOrg: vi.fn(),
}));
vi.mock("~/partners/lib/invites.server", () => ({
  createPartnerInvite: vi.fn(),
  revokePartnerInvite: vi.fn(),
}));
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
  addPartnerMember,
  movePartnerMember,
  removePartnerMember,
  setPartnerMemberRole,
  updatePartnerOrg,
} from "~/partners/lib/partner-org-records.server";
import { runManagePartnerMember, MANAGE_PARTNER_MEMBER_TOOL } from "../manage-partner-member";

const mockPrisma = prisma as unknown as {
  partnerContact: { findUnique: ReturnType<typeof vi.fn> };
  partnerMembership: { upsert: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn> };
  partnerOrg: { update: ReturnType<typeof vi.fn> };
  partnerActivity: { create: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("manage_partner_member", () => {
  it("requires mcp:write scope", () => {
    expect(MANAGE_PARTNER_MEMBER_TOOL.requiredScope).toBe("mcp:write");
  });

  it("rejects non-Core callers", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runManagePartnerMember("u1", { action: "add", orgId: "org-1", contactId: "c1" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  describe("add", () => {
    it("404s on an unknown contact", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      mockPrisma.partnerContact = { findUnique: vi.fn().mockResolvedValue(null) };
      await expect(
        runManagePartnerMember("u1", { action: "add", orgId: "org-1", contactId: "missing" }),
      ).rejects.toMatchObject({ name: "McpNotFoundError" });
    });

    it("adds the member through the owner", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      mockPrisma.partnerContact = { findUnique: vi.fn().mockResolvedValue({ id: "c1" }) };

      const out = await runManagePartnerMember("u1", { action: "add", orgId: "org-1", contactId: "c1" });
      expect(out).toMatchObject({ ok: true });
      expect(addPartnerMember).toHaveBeenCalledWith("org-1", "c1", { actorUserId: "u1" });
    });
  });

  describe("set_primary", () => {
    it("requires membershipId", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      await expect(
        runManagePartnerMember("u1", { action: "set_primary", orgId: "org-1" }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
    });

    it("404s when the membership isn't an active member of this org", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      mockPrisma.partnerMembership = { upsert: vi.fn(), findFirst: vi.fn().mockResolvedValue(null) };
      await expect(
        runManagePartnerMember("u1", { action: "set_primary", orgId: "org-1", membershipId: "m1" }),
      ).rejects.toMatchObject({ name: "McpNotFoundError" });
    });

    it("sets the org's primaryContactId", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      mockPrisma.partnerMembership = {
        upsert: vi.fn(),
        findFirst: vi.fn().mockResolvedValue({ id: "m1" }),
      };

      const out = await runManagePartnerMember("u1", {
        action: "set_primary",
        orgId: "org-1",
        membershipId: "m1",
      });
      expect(out).toMatchObject({ ok: true });
      expect(updatePartnerOrg).toHaveBeenCalledWith("org-1", { primaryContactId: "m1" }, { actorUserId: "u1" });
    });
  });

  describe("set_role, move and remove", () => {
    it("sets a role through the owner and 404s when no member matches", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(setPartnerMemberRole).mockResolvedValue(true);
      await runManagePartnerMember("u1", { action: "set_role", orgId: "org-1", membershipId: "m1", displayRole: " CTO " });
      expect(setPartnerMemberRole).toHaveBeenCalledWith(
        { orgId: "org-1", membershipId: "m1", role: "CTO" },
        { actorUserId: "u1" },
      );
      vi.mocked(setPartnerMemberRole).mockResolvedValue(false);
      await expect(
        runManagePartnerMember("u1", { action: "set_role", orgId: "org-1", membershipId: "m1" }),
      ).rejects.toMatchObject({ name: "McpNotFoundError" });
    });

    it("moves a member through the owner and maps its refusals", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(movePartnerMember).mockResolvedValue({ ok: true });
      await runManagePartnerMember("u1", { action: "move", orgId: "org-1", membershipId: "m1", targetOrgId: "org-2" });
      expect(movePartnerMember).toHaveBeenCalledWith(
        { orgId: "org-1", membershipId: "m1", targetOrgId: "org-2" },
        { actorUserId: "u1" },
      );
      vi.mocked(movePartnerMember).mockResolvedValue({ error: "same-org" });
      await expect(
        runManagePartnerMember("u1", { action: "move", orgId: "org-1", membershipId: "m1", targetOrgId: "org-1" }),
      ).rejects.toMatchObject({ name: "McpInvalidError" });
      vi.mocked(movePartnerMember).mockResolvedValue({ error: "target-not-found" });
      await expect(
        runManagePartnerMember("u1", { action: "move", orgId: "org-1", membershipId: "m1", targetOrgId: "x" }),
      ).rejects.toMatchObject({ name: "McpNotFoundError" });
    });

    it("removes a member through the owner and 404s when none matches", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(removePartnerMember).mockResolvedValue(true);
      await runManagePartnerMember("u1", { action: "remove", orgId: "org-1", membershipId: "m1" });
      expect(removePartnerMember).toHaveBeenCalledWith({ orgId: "org-1", membershipId: "m1" }, { actorUserId: "u1" });
      vi.mocked(removePartnerMember).mockResolvedValue(false);
      await expect(
        runManagePartnerMember("u1", { action: "remove", orgId: "org-1", membershipId: "m1" }),
      ).rejects.toMatchObject({ name: "McpNotFoundError" });
    });
  });
});
