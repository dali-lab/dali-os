// Tests for the new CRM actions added to manage_partner_application:
//   update_title, save_eval, save_acceptance, add_note,
//   update_domain_scope (extended with expectedChallenges).
// No assign_meeter — this model has no ownership, so there is no meeter to assign.

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    $transaction: vi.fn(),
    term: { findMany: vi.fn() },
    partnerApplicationTargetTerm: { deleteMany: vi.fn(), createMany: vi.fn() },
    partnerApplication: {
      update: vi.fn(),
      findUnique: vi.fn(),
    },
    partnerApplicationDomain: {
      findUnique: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    domain: { findUnique: vi.fn() },
    partnerActivity: {
      create: vi.fn(),
    },
  },
}));

vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn() };
});

vi.mock("~/partners/lib/partner-application-scope.server", () => ({
  addApplicationDomain: vi.fn(),
  updateApplicationDomain: vi.fn(),
  removeApplicationDomain: vi.fn(),
}));

vi.mock("~/partners/lib/application-form.server", () => ({
  setApplicationFormBinding: vi.fn(),
  clearApplicationFormBinding: vi.fn(),
}));

vi.mock("~/partners/lib/partner-application-update.server", () => ({ updatePartnerApplication: vi.fn() }));

vi.mock("~/partners/lib/partner-activity.server", () => ({
  setApplicationStage: vi.fn().mockResolvedValue("New"),
  logPartnerActivity: vi.fn().mockResolvedValue(undefined),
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
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import { updatePartnerApplication } from "~/partners/lib/partner-application-update.server";
import {
  runManagePartnerApplication,
  MANAGE_PARTNER_APPLICATION_TOOL,
} from "../manage-partner-application";
import {
  runEvaluatePartnerApplication,
  EVALUATE_PARTNER_APPLICATION_TOOL,
} from "../evaluate-partner-application";
import {
  addApplicationDomain,
  removeApplicationDomain,
  updateApplicationDomain,
} from "~/partners/lib/partner-application-scope.server";
import {
  runSetPartnerApplicationScope,
  SET_PARTNER_APPLICATION_SCOPE_TOOL,
} from "../set-partner-application-scope";
import { setApplicationFormBinding, clearApplicationFormBinding } from "~/partners/lib/application-form.server";

const mockPrisma = prisma as unknown as {
  partnerApplication: {
    update: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
  };
  partnerApplicationDomain: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  domain: { findUnique: ReturnType<typeof vi.fn> };
  partnerActivity: {
    create: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(updatePartnerApplication).mockResolvedValue(true);
});

// ─── scope / gate ──────────────────────────────────────────────────────────────

describe("manage_partner_application metadata", () => {
  it("requires mcp:write scope", () => {
    expect(MANAGE_PARTNER_APPLICATION_TOOL.requiredScope).toBe("mcp:write");
  });

  it("rejects non-Core callers", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runManagePartnerApplication("u1", { action: "update_title", applicationId: "a1", title: "x" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });
});

// ─── update_title ──────────────────────────────────────────────────────────────

describe("update_title", () => {
  it("updates the title", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const out = await runManagePartnerApplication("u1", {
      action: "update_title",
      applicationId: "a1",
      title: "New Title",
    });
    expect(out).toMatchObject({ ok: true });
    expect(updatePartnerApplication).toHaveBeenCalledWith("a1", { title: "New Title" }, { actorUserId: "u1" });
  });

  it("rejects empty title", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runManagePartnerApplication("u1", {
        action: "update_title",
        applicationId: "a1",
        title: "   ",
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("throws McpNotFoundError when the application is missing", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(updatePartnerApplication).mockResolvedValue(false);
    await expect(
      runManagePartnerApplication("u1", {
        action: "update_title",
        applicationId: "missing",
        title: "Whatever",
      }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});

// ─── save_eval ────────────────────────────────────────────────────────────────

describe("save_eval", () => {
  it("saves criterion scores and logs Evaluated activity", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(logPartnerActivity).mockResolvedValue(undefined);

    const out = await runEvaluatePartnerApplication("u1", {
      action: "save_eval",
      applicationId: "a1",
      evalScores: { feasibility: 4, impact: 5 },
      interviewRating: 4,
      evalNotes: "Great team",
    });
    expect(out).toMatchObject({ ok: true });
    expect(updatePartnerApplication).toHaveBeenCalledWith(
      "a1",
      expect.objectContaining({ interviewRating: 4 }),
      { actorUserId: "u1" },
    );
    expect(logPartnerActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        applicationId: "a1",
        type: "Evaluated",
        metadata: { interviewRating: 4 },
      }),
    );
  });

  it("rejects an unknown criterion key", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runEvaluatePartnerApplication("u1", {
        action: "save_eval",
        applicationId: "a1",
        evalScores: { badKey: 3 },
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("rejects out-of-range scores", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runEvaluatePartnerApplication("u1", {
        action: "save_eval",
        applicationId: "a1",
        evalScores: { feasibility: 6 },
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("saves with no scores (just notes)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(logPartnerActivity).mockResolvedValue(undefined);
    const out = await runEvaluatePartnerApplication("u1", {
      action: "save_eval",
      applicationId: "a1",
      evalNotes: "First impressions noted",
    });
    expect(out).toMatchObject({ ok: true });
  });
});

// ─── save_acceptance ──────────────────────────────────────────────────────────

describe("save_acceptance", () => {
  it("saves ambiguity rating and funding type", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const out = await runEvaluatePartnerApplication("u1", {
      action: "save_acceptance",
      applicationId: "a1",
      ambiguityRating: 3,
      fundingType: "DALI_GL",
    });
    expect(out).toMatchObject({ ok: true });
    expect(updatePartnerApplication).toHaveBeenCalledWith(
      "a1",
      expect.objectContaining({ ambiguityRating: 3, fundingType: "DALI_GL" }),
      { actorUserId: "u1" },
    );
  });

  it("rejects an invalid fundingType", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runEvaluatePartnerApplication("u1", {
        action: "save_acceptance",
        applicationId: "a1",
        fundingType: "NOT_A_TYPE",
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("requires at least one field", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runEvaluatePartnerApplication("u1", {
        action: "save_acceptance",
        applicationId: "a1",
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("clamps ambiguity rating to 1-5", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await runEvaluatePartnerApplication("u1", {
      action: "save_acceptance",
      applicationId: "a1",
      ambiguityRating: 99,
    });
    expect(updatePartnerApplication).toHaveBeenCalledWith(
      "a1",
      expect.objectContaining({ ambiguityRating: 5 }),
      { actorUserId: "u1" },
    );
  });
});

// ─── add_note ─────────────────────────────────────────────────────────────────

describe("add_note", () => {
  it("logs a Note activity", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.partnerApplication.findUnique.mockResolvedValue({ id: "a1" });
    vi.mocked(logPartnerActivity).mockResolvedValue(undefined);

    const out = await runEvaluatePartnerApplication("u1", {
      action: "add_note",
      applicationId: "a1",
      body: "Had a great discovery call",
    });
    expect(out).toMatchObject({ ok: true });
    expect(logPartnerActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        applicationId: "a1",
        type: "Note",
        body: "Had a great discovery call",
        actorUserId: "u1",
      }),
    );
  });

  it("rejects empty body", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runEvaluatePartnerApplication("u1", {
        action: "add_note",
        applicationId: "a1",
        body: "   ",
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("throws McpNotFoundError when application missing", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.partnerApplication.findUnique.mockResolvedValue(null);
    await expect(
      runEvaluatePartnerApplication("u1", {
        action: "add_note",
        applicationId: "missing",
        body: "note",
      }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});

// ─── update_domain_scope with expectedChallenges ──────────────────────────────

describe("update_domain_scope (expectedChallenges)", () => {
  it("writes a paragraph block for expectedChallenges", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.partnerApplicationDomain.findUnique.mockResolvedValue({ id: "dom-1" });
    (updateApplicationDomain as any).mockResolvedValue({ id: "dom-1" });

    const out = await runSetPartnerApplicationScope("u1", {
      action: "update_domain_scope",
      applicationDomainId: "dom-1",
      expectedMembers: 2,
      expectedChallenges: "Build a real-time dashboard",
    });
    expect(out).toMatchObject({ ok: true });
    const updateCall = (updateApplicationDomain as any).mock.calls[0][0] as {
      data: { expectedChallenges: unknown[] };
    };
    expect(updateCall.data.expectedChallenges).toBeInstanceOf(Array);
    expect(updateCall.data.expectedChallenges[0]).toMatchObject({
      type: "paragraph",
      content: expect.arrayContaining([
        expect.objectContaining({ text: "Build a real-time dashboard" }),
      ]),
    });
  });

  it("does not write expectedChallenges when not provided", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.partnerApplicationDomain.findUnique.mockResolvedValue({ id: "dom-1" });
    (updateApplicationDomain as any).mockResolvedValue({ id: "dom-1" });

    await runSetPartnerApplicationScope("u1", {
      action: "update_domain_scope",
      applicationDomainId: "dom-1",
      expectedMembers: 3,
    });
    const updateCall = (updateApplicationDomain as any).mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(updateCall.data).not.toHaveProperty("expectedChallenges");
  });
});


describe("update_details preserves term planning", () => {
  it("retains existing target rows and their planning fields", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(prisma.term.findMany).mockResolvedValue([{ id: "kept" }, { id: "added" }] as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) => callback(prisma));
    await runManagePartnerApplication("u1", {
      action: "update_details", applicationId: "a1", targetTermIds: ["kept", "added"],
    });
    expect(prisma.partnerApplicationTargetTerm.deleteMany).toHaveBeenCalledWith({
      where: { applicationId: "a1", termId: { notIn: ["kept", "added"] } },
    });
    expect(prisma.partnerApplicationTargetTerm.createMany).toHaveBeenCalledWith({
      data: [{ applicationId: "a1", termId: "kept" }, { applicationId: "a1", termId: "added" }],
      skipDuplicates: true,
    });
  });
});

// ─── split tools ───────────────────────────────────────────────────────────────

describe("partner application split", () => {
  const actionsOf = (tool: { inputSchema: { properties: Record<string, unknown> } }) =>
    (tool.inputSchema.properties.action as { enum: string[] }).enum;

  it("gives each tool only its own actions", () => {
    expect(actionsOf(MANAGE_PARTNER_APPLICATION_TOOL)).toEqual([
      "create", "update_stage", "update_title", "update_details", "start_return", "delete",
    ]);
    expect(actionsOf(EVALUATE_PARTNER_APPLICATION_TOOL)).toEqual(["save_eval", "save_acceptance", "add_note"]);
    expect(actionsOf(SET_PARTNER_APPLICATION_SCOPE_TOOL)).toEqual([
      "set_form", "clear_form", "add_domain", "update_domain_scope", "remove_domain",
    ]);
  });

  it("keeps the old actions out of manage_partner_application", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    for (const action of ["save_eval", "add_note", "set_form", "remove_domain"]) {
      await expect(runManagePartnerApplication("u1", { action })).rejects.toMatchObject({ name: "McpInvalidError" });
    }
  });

  it("rejects non-Core callers on both new tools", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(
      runEvaluatePartnerApplication("u1", { action: "add_note", applicationId: "a1", body: "x" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
    await expect(
      runSetPartnerApplicationScope("u1", { action: "clear_form" }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
    expect(clearApplicationFormBinding).not.toHaveBeenCalled();
  });

  it("rejects an evaluate action that is not an evaluation", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runEvaluatePartnerApplication("u1", { action: "update_stage", applicationId: "a1" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("binds and clears the application form", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(setApplicationFormBinding).mockResolvedValue({ ok: true } as never);
    await runSetPartnerApplicationScope("u1", { action: "set_form", formId: "f1" });
    expect(setApplicationFormBinding).toHaveBeenCalledWith("f1", "u1", { allowMove: false });
    await runSetPartnerApplicationScope("u1", { action: "set_form", formId: "f1", allowMove: true });
    expect(setApplicationFormBinding).toHaveBeenLastCalledWith("f1", "u1", { allowMove: true });
    await runSetPartnerApplicationScope("u1", { action: "clear_form" });
    expect(clearApplicationFormBinding).toHaveBeenCalled();
  });

  it("refuses a form binding the helper rejects", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(setApplicationFormBinding).mockResolvedValue({ ok: false, error: "No such form" } as never);
    await expect(
      runSetPartnerApplicationScope("u1", { action: "set_form", formId: "f1" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("adds a domain and rejects a duplicate", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.partnerApplication.findUnique.mockResolvedValue({ id: "a1" });
    mockPrisma.domain.findUnique.mockResolvedValue({ id: "d1" });
    (addApplicationDomain as any).mockResolvedValueOnce({ id: "ad1" });
    await expect(
      runSetPartnerApplicationScope("u1", { action: "add_domain", applicationId: "a1", domainId: "d1" }),
    ).resolves.toEqual({ id: "ad1" });
    (addApplicationDomain as any).mockRejectedValueOnce({ code: "P2002" });
    await expect(
      runSetPartnerApplicationScope("u1", { action: "add_domain", applicationId: "a1", domainId: "d1" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(addApplicationDomain).toHaveBeenCalledWith({ applicationId: "a1", domainId: "d1", expectedMembers: 0, actorId: "u1" });
  });

  it("removes a domain and 404s a missing one", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    (removeApplicationDomain as any).mockResolvedValueOnce({});
    await expect(
      runSetPartnerApplicationScope("u1", { action: "remove_domain", applicationDomainId: "ad1" }),
    ).resolves.toEqual({ ok: true });
    expect(removeApplicationDomain).toHaveBeenCalledWith({ id: "ad1", actorId: "u1" });
    (removeApplicationDomain as any).mockRejectedValueOnce({ code: "P2025" });
    await expect(
      runSetPartnerApplicationScope("u1", { action: "remove_domain", applicationDomainId: "ad1" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });
});
