import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    gmailIntegration: { findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import {
  runManageEmailSender,
  MANAGE_EMAIL_SENDER_TOOL,
} from "~/mcp/tools/admin/manage-email-sender";
import type { McpCtx } from "~/mcp/registry";

function makeCtx(userId = "u-core"): McpCtx {
  return {
    user: {
      id: userId,
      daliEmail: null,
      dartmouthEmail: null,
      netId: null,
      firstName: "Core",
      lastName: "Lead",
    },
    scopes: ["mcp:admin"],
    request: new Request("http://localhost/"),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(true);
  (prisma.gmailIntegration.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
    id: "gi-1",
  });
  (prisma.gmailIntegration.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
});

describe("manage_email_sender", () => {
  it("requires mcp:admin scope", () => {
    expect(MANAGE_EMAIL_SENDER_TOOL.requiredScope).toBe("mcp:admin");
  });

  it("throws McpForbiddenError when caller is not Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runManageEmailSender(makeCtx("u-nobody"), {
        action: "disable",
        integrationId: "gi-1",
      }),
    ).rejects.toMatchObject({ name: "McpForbiddenError", status: 403 });
    expect(prisma.gmailIntegration.update).not.toHaveBeenCalled();
  });

  it("throws McpNotFoundError when integration does not exist", async () => {
    (prisma.gmailIntegration.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    await expect(
      runManageEmailSender(makeCtx(), { action: "disable", integrationId: "gi-missing" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError", status: 404 });
    expect(prisma.gmailIntegration.update).not.toHaveBeenCalled();
  });

  describe("action: disable", () => {
    it("sets enabled=false and returns ok", async () => {
      const out = await runManageEmailSender(makeCtx(), {
        action: "disable",
        integrationId: "gi-1",
      });
      expect(out).toEqual({ ok: true });
      expect(prisma.gmailIntegration.update).toHaveBeenCalledWith({
        where: { id: "gi-1" },
        data: { enabled: false },
      });
      expect(logAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: "email.sender.disable", userId: "u-core", targetId: "gi-1" }),
      );
    });

    it("audits nothing when the integration does not exist", async () => {
      (prisma.gmailIntegration.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      await expect(runManageEmailSender(makeCtx(), { action: "disable", integrationId: "x" })).rejects.toThrow();
      expect(logAuditEvent).not.toHaveBeenCalled();
    });
  });

  describe("action: save_cap", () => {
    it("sets a positive dailyCap", async () => {
      const out = await runManageEmailSender(makeCtx(), {
        action: "save_cap",
        integrationId: "gi-1",
        dailyCap: 500,
      });
      expect(out).toEqual({ ok: true, dailyCap: 500 });
      expect(prisma.gmailIntegration.update).toHaveBeenCalledWith({
        where: { id: "gi-1" },
        data: { dailyCap: 500 },
      });
    });

    it("clears dailyCap when dailyCap=0", async () => {
      const out = await runManageEmailSender(makeCtx(), {
        action: "save_cap",
        integrationId: "gi-1",
        dailyCap: 0,
      });
      expect(out).toEqual({ ok: true, dailyCap: null });
      expect(prisma.gmailIntegration.update).toHaveBeenCalledWith({
        where: { id: "gi-1" },
        data: { dailyCap: null },
      });
    });

    it("clears dailyCap when dailyCap is omitted", async () => {
      const out = await runManageEmailSender(makeCtx(), {
        action: "save_cap",
        integrationId: "gi-1",
      });
      expect(out).toEqual({ ok: true, dailyCap: null });
    });

    it("floors decimal dailyCap values", async () => {
      const out = await runManageEmailSender(makeCtx(), {
        action: "save_cap",
        integrationId: "gi-1",
        dailyCap: 99.9,
      });
      expect(out).toEqual({ ok: true, dailyCap: 99 });
      expect(logAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: "email.sender.cap", metadata: { dailyCap: 99 } }),
      );
    });
  });

  it("audits a disable and a cap change as the caller", async () => {
    await runManageEmailSender(makeCtx(), { action: "disable", integrationId: "gi-1" });
    await runManageEmailSender(makeCtx(), { action: "save_cap", integrationId: "gi-1", dailyCap: 40 });
    expect(vi.mocked(logAuditEvent).mock.calls.map(([e]) => [e.action, e.userId, e.targetId, e.metadata])).toEqual([
      ["email.sender.disable", "u-core", "gi-1", undefined],
      ["email.sender.cap", "u-core", "gi-1", { dailyCap: 40 }],
    ]);
  });

  it("audits nothing for a refused or unknown action", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await runManageEmailSender(makeCtx(), { action: "disable", integrationId: "gi-1" }).catch(() => {});
    vi.mocked(isCore).mockResolvedValue(true);
    await runManageEmailSender(makeCtx(), { action: "nope", integrationId: "gi-1" }).catch(() => {});
    expect(logAuditEvent).not.toHaveBeenCalled();
  });
});
