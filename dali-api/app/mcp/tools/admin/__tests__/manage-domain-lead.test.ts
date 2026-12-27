import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({
  isAdmin: vi.fn(),
  isLabMember: vi.fn(),
  currentTerm: vi.fn(),
}));
vi.mock("~/admin/lib/domain-leads.server", () => ({ addDomainLead: vi.fn(), removeDomainLead: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isAdmin, isLabMember, currentTerm } from "~/lib/roles";
import { addDomainLead, removeDomainLead } from "~/admin/lib/domain-leads.server";
import {
  runManageDomainLead,
  MANAGE_DOMAIN_LEAD_TOOL,
} from "~/mcp/tools/admin/manage-domain-lead";
import type { McpCtx } from "~/mcp/registry";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

function makeCtx(userId = "admin-u1"): McpCtx {
  return {
    user: {
      id: userId,
      daliEmail: null,
      dartmouthEmail: null,
      netId: null,
      firstName: "Admin",
      lastName: "User",
    },
    scopes: ["mcp:admin"],
    request: new Request("https://example.com"),
  };
}

const FAKE_TERM = { id: "term-26s", name: "26S" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isLabMember).mockResolvedValue(true);
});

describe("manage_domain_lead", () => {
  it("requires the mcp:admin scope", () => {
    expect(MANAGE_DOMAIN_LEAD_TOOL.requiredScope).toBe("mcp:admin");
  });

  it("throws Forbidden when caller is not an admin", async () => {
    vi.mocked(isAdmin).mockResolvedValue(false);
    await expect(
      runManageDomainLead(makeCtx(), { action: "add", domainId: "d1", userId: "u2" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError", status: 403 });
  });

  describe("add", () => {
    it("adds an assignment for the current term through addDomainLead", async () => {
      vi.mocked(isAdmin).mockResolvedValue(true);
      vi.mocked(currentTerm).mockResolvedValue(FAKE_TERM as never);

      const assignment = {
        id: "dla-1",
        userId: "u2",
        domainId: "d1",
        termId: FAKE_TERM.id,
        user: { id: "u2" },
        domain: { id: "d1" },
        term: FAKE_TERM,
      };
      vi.mocked(addDomainLead).mockResolvedValue(assignment as never);

      const out = await runManageDomainLead(makeCtx(), {
        action: "add",
        domainId: "d1",
        userId: "u2",
      });

      expect(addDomainLead).toHaveBeenCalledWith({
        userId: "u2",
        domainId: "d1",
        termId: FAKE_TERM.id,
        actorId: "admin-u1",
        request: expect.any(Request),
      });
      expect(out).toMatchObject({ id: "dla-1", termId: FAKE_TERM.id });
    });

    it("refuses a userId that is not a lab member", async () => {
      vi.mocked(isAdmin).mockResolvedValue(true);
      vi.mocked(isLabMember).mockResolvedValue(false);
      vi.mocked(currentTerm).mockResolvedValue(FAKE_TERM as never);

      await expect(
        runManageDomainLead(makeCtx(), { action: "add", domainId: "d1", userId: "outsider" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
      expect(addDomainLead).not.toHaveBeenCalled();
    });

    it("throws InvalidError when there is no current term", async () => {
      vi.mocked(isAdmin).mockResolvedValue(true);
      vi.mocked(currentTerm).mockResolvedValue(null as never);

      await expect(
        runManageDomainLead(makeCtx(), { action: "add", domainId: "d1", userId: "u2" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
    });
  });

  describe("remove", () => {
    it("removes an assignment through removeDomainLead", async () => {
      vi.mocked(isAdmin).mockResolvedValue(true);

      const out = await runManageDomainLead(makeCtx(), {
        action: "remove",
        assignmentId: "dla-1",
      });

      expect(removeDomainLead).toHaveBeenCalledWith({
        assignmentId: "dla-1",
        actorId: "admin-u1",
        request: expect.any(Request),
      });
      expect(out).toEqual({ ok: true });
    });
  });
});
