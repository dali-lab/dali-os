import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    staffingCycle: { findUnique: vi.fn() },
    staffingMentorRole: { upsert: vi.fn() },
    externalMentor: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    project: { findUnique: vi.fn() },
    domain: { findUnique: vi.fn() },
    staffingBoardMember: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
  },
}));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, canManageStaffing: vi.fn() };
});
vi.mock("~/projects/lib/staffing-events.server", () => ({
  publishCycleChange: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/staffing-assign.server", async (orig) => ({
  ...(await orig<object>()),
  assignStaffing: vi.fn(),
  setDomainEligibility: vi.fn(),
}));
vi.mock("~/projects/lib/staffing-roster.server", () => ({
  setStaffingMentorRole: vi.fn().mockResolvedValue({ changed: true }),
  addExternalMentor: vi.fn().mockResolvedValue({ id: "em1" }),
  removeExternalMentor: vi.fn().mockResolvedValue({ removed: true }),
  addStaffingBoardMember: vi.fn().mockResolvedValue({ added: true }),
  removeStaffingBoardMember: vi.fn().mockResolvedValue({ removed: true }),
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/projects/lib/form-slots", () => ({
  GATE_AUDIENCES: ["NewMembers", "Members", "Mentors", "Group"],
  SLOTS: { "intent-to-work": "Intent to Work", "project-bids": "Project Bids", "level-up": "Level Up" },
}));
vi.mock("~/projects/lib/slot-settings.server", () => ({
  changeSlotForm: vi.fn(),
  changeSlotLock: vi.fn(),
  changeSlotOpen: vi.fn(),
  saveSlotMapping: vi.fn(),
}));
vi.mock("~/mcp/tools/term-codes", () => ({ resolveTermCodes: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { canManageStaffing } from "~/lib/roles";
import {
  addExternalMentor,
  addStaffingBoardMember,
  removeExternalMentor,
  removeStaffingBoardMember,
  setStaffingMentorRole,
} from "~/projects/lib/staffing-roster.server";
import { assignStaffing, setDomainEligibility } from "~/projects/lib/staffing-assign.server";
import { validateInput, type JsonSchema } from "~/lib/mcp-input";
import { runManageStaffing, MANAGE_STAFFING_TOOL } from "~/mcp/tools/projects-extra/manage-staffing";
import { changeSlotForm, changeSlotLock, changeSlotOpen, saveSlotMapping } from "~/projects/lib/slot-settings.server";
import { resolveTermCodes } from "~/mcp/tools/term-codes";

const mockPrisma = prisma as unknown as {
  staffingCycle: { findUnique: ReturnType<typeof vi.fn> };
  staffingMentorRole: { upsert: ReturnType<typeof vi.fn> };
  externalMentor: {
    upsert: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  project: { findUnique: ReturnType<typeof vi.fn> };
  domain: { findUnique: ReturnType<typeof vi.fn> };
  staffingBoardMember: {
    upsert: ReturnType<typeof vi.fn>;
    deleteMany: ReturnType<typeof vi.fn>;
  };
  user: { findUnique: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.staffingCycle.findUnique.mockResolvedValue({ id: "c1" });
});

describe("manage_staffing", () => {
  it("requires mcp:write scope", () => {
    expect(MANAGE_STAFFING_TOOL.requiredScope).toBe("mcp:write");
  });

  it("throws McpForbiddenError for non-staffing-manager", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(false);
    await expect(
      runManageStaffing("u1", { action: "set_mentor_role", cycleId: "c1", userId: "u2", isMentor: true }),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
  });

  it("throws McpInvalidError for unknown action", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    await expect(
      runManageStaffing("u1", { action: "fly_to_moon", cycleId: "c1" } as any),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("set_mentor_role goes through the roster owner as the caller", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    const out = await runManageStaffing("u1", {
      action: "set_mentor_role",
      cycleId: "c1",
      userId: "u2",
      isMentor: true,
    });
    expect(out).toMatchObject({ ok: true });
    expect(setStaffingMentorRole).toHaveBeenCalledWith({
      cycleId: "c1",
      userId: "u2",
      isMentor: true,
      actorId: "u1",
    });
  });

  it("add_board_member adds a DALI member through the roster owner (A4)", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    mockPrisma.user.findFirst.mockResolvedValue({ id: "u2" });
    const out = await runManageStaffing("u1", {
      action: "add_board_member",
      cycleId: "c1",
      userId: "u2",
    });
    expect(out).toMatchObject({ ok: true });
    expect(mockPrisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "u2", daliMember: { isNot: null } }),
      }),
    );
    expect(addStaffingBoardMember).toHaveBeenCalledWith({ cycleId: "c1", userId: "u2", actorId: "u1" });
  });

  it("remove_board_member goes through the roster owner", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    const out = await runManageStaffing("u1", {
      action: "remove_board_member",
      cycleId: "c1",
      userId: "u2",
    });
    expect(out).toMatchObject({ ok: true });
    expect(removeStaffingBoardMember).toHaveBeenCalledWith({ cycleId: "c1", userId: "u2", actorId: "u1" });
  });

  it("add_external_mentor checks the project and domain, then calls the owner", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.domain.findUnique.mockResolvedValue({ id: "d1" });
    const out = await runManageStaffing("u1", {
      action: "add_external_mentor",
      cycleId: "c1",
      userId: "u2",
      projectId: "p1",
      domainId: "d1",
    });
    expect(out).toEqual({ ok: true, id: "em1" });
    expect(addExternalMentor).toHaveBeenCalledWith({
      cycleId: "c1",
      projectId: "p1",
      userId: "u2",
      domainId: "d1",
      actorId: "u1",
    });
  });

  it("remove_external_mentor 404s when the owner finds nothing to remove", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    await runManageStaffing("u1", { action: "remove_external_mentor", cycleId: "c1", externalMentorId: "em1" });
    expect(removeExternalMentor).toHaveBeenCalledWith({ id: "em1", actorId: "u1" });
    vi.mocked(removeExternalMentor).mockResolvedValueOnce({ removed: false });
    await expect(
      runManageStaffing("u1", { action: "remove_external_mentor", cycleId: "c1", externalMentorId: "gone" }),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("add_board_member rejects a non-DALI-member user (A4)", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    mockPrisma.user.findFirst.mockResolvedValue(null);
    await expect(
      runManageStaffing("u1", { action: "add_board_member", cycleId: "c1", userId: "u-nope" }),
    ).rejects.toMatchObject({ name: "McpInvalidError" });
    expect(addStaffingBoardMember).not.toHaveBeenCalled();
  });
});

describe("manage_staffing assign and set_eligibility", () => {
  const request = new Request("http://x");

  beforeEach(() => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
  });

  it("lists both actions and needs only action in the schema", () => {
    const schema = MANAGE_STAFFING_TOOL.inputSchema as JsonSchema & { properties: { action: { enum: string[] } } };
    expect(schema.properties.action.enum).toEqual(expect.arrayContaining(["assign", "set_eligibility"]));
    expect(schema.required).toEqual(["action"]);
    expect(validateInput({ action: "assign", cycleId: "c1", userId: "u", projectId: null }, schema).ok).toBe(true);
    expect(validateInput({ action: "assign", cycleId: "c1", userId: "u", projectId: 1 }, schema).ok).toBe(false);
  });

  it("assign proposes a placement as the caller", async () => {
    vi.mocked(assignStaffing).mockResolvedValue({ proposed: 1, clearedProposed: 0 } as never);
    const out = await runManageStaffing(
      "u1",
      { action: "assign", cycleId: "c1", userId: "u2", projectId: "p1", domains: [{ domainId: "d1", level: "P2" }] },
      { request },
    );
    expect(out).toEqual({ ok: true, proposed: 1, clearedProposed: 0 });
    expect(assignStaffing).toHaveBeenCalledWith(
      expect.objectContaining({ cycleId: "c1", userId: "u2", projectId: "p1", actorId: "u1", request }),
    );
    expect(mockPrisma.staffingCycle.findUnique).not.toHaveBeenCalled();
  });

  it("assign with projectId null removes the member", async () => {
    vi.mocked(assignStaffing).mockResolvedValue({ proposed: 0, clearedProposed: 2 } as never);
    await runManageStaffing("u1", { action: "assign", cycleId: "c1", userId: "u2", projectId: null, fromProjectId: "p9" });
    expect(assignStaffing).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: null, fromProjectId: "p9", domains: [] }),
    );
  });

  it("assign requires cycleId, userId and an explicit projectId", async () => {
    await expect(runManageStaffing("u1", { action: "assign", userId: "u2", projectId: "p1" })).rejects.toMatchObject({
      name: "McpInvalidError",
    });
    await expect(runManageStaffing("u1", { action: "assign", cycleId: "c1", userId: "u2" })).rejects.toMatchObject({
      name: "McpInvalidError",
      message: expect.stringContaining("projectId"),
    });
    expect(assignStaffing).not.toHaveBeenCalled();
  });

  it("set_eligibility sets the level without a cycle", async () => {
    vi.mocked(setDomainEligibility).mockResolvedValue({ created: true } as never);
    const out = await runManageStaffing("u1", { action: "set_eligibility", userId: "u2", domainId: "d1", level: "P3" });
    expect(out).toEqual({ ok: true, created: true });
    expect(setDomainEligibility).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u2", domainId: "d1", level: "P3", actorId: "u1" }),
    );
  });

  it("set_eligibility requires userId, domainId and level", async () => {
    await expect(runManageStaffing("u1", { action: "set_eligibility", userId: "u2", domainId: "d1" })).rejects.toMatchObject({
      name: "McpInvalidError",
    });
    expect(setDomainEligibility).not.toHaveBeenCalled();
  });

  it.each([
    ["assign", { cycleId: "c1", userId: "u2", projectId: "p1" }],
    ["set_eligibility", { userId: "u2", domainId: "d1", level: "P2" }],
  ] as const)("%s is refused to a non-manager before anything is written", async (action, args) => {
    vi.mocked(canManageStaffing).mockResolvedValue(false);
    await expect(runManageStaffing("u1", { action, ...args } as never)).rejects.toMatchObject({ status: 403 });
    expect(assignStaffing).not.toHaveBeenCalled();
    expect(setDomainEligibility).not.toHaveBeenCalled();
  });
});

describe("manage_staffing slot forms", () => {
  beforeEach(() => {
    vi.mocked(canManageStaffing).mockResolvedValue(true);
    vi.mocked(changeSlotForm).mockResolvedValue({ ok: true });
    vi.mocked(changeSlotOpen).mockResolvedValue({ ok: true });
    vi.mocked(changeSlotLock).mockResolvedValue({ ok: true });
    vi.mocked(resolveTermCodes).mockResolvedValue([{ id: "t26f", code: "26F", sortKey: 20264 }]);
  });

  const validate = (args: Record<string, unknown>) =>
    validateInput(args, MANAGE_STAFFING_TOOL.inputSchema as unknown as JsonSchema).ok;

  it("accepts the slot actions in the schema and rejects an unknown slot", () => {
    expect(validate({ action: "set_slot_published", termCode: "26F", slot: "project-bids", published: false })).toBe(true);
    expect(validate({ action: "set_slot_gate", cycleId: "c1", slot: "intent-to-work", gateAudience: null })).toBe(true);
    expect(validate({ action: "set_slot_published", slot: "staffing-vibes", published: true })).toBe(false);
  });

  it.each([
    ["set_slot_form", { formId: "f1" }],
    ["set_slot_published", { published: false }],
    ["set_slot_gate", { gateAudience: null }],
    ["set_slot_mapping", { columns: [] }],
  ])("refuses %s to a non-staffing-manager", async (action, args) => {
    vi.mocked(canManageStaffing).mockResolvedValue(false);
    await expect(
      runManageStaffing("u1", { action, cycleId: "c1", slot: "project-bids", ...args } as never),
    ).rejects.toMatchObject({ name: "McpForbiddenError" });
    expect(changeSlotForm).not.toHaveBeenCalled();
    expect(changeSlotOpen).not.toHaveBeenCalled();
    expect(changeSlotLock).not.toHaveBeenCalled();
    expect(saveSlotMapping).not.toHaveBeenCalled();
  });

  it("set_slot_published closes the round's form found by term code", async () => {
    mockPrisma.staffingCycle.findUnique.mockResolvedValue({ id: "cycle-26f" });
    const out = await runManageStaffing("u1", {
      action: "set_slot_published",
      termCode: "26F",
      slot: "project-bids",
      published: false,
    } as never);
    expect(out).toEqual({ ok: true });
    expect(resolveTermCodes).toHaveBeenCalledWith(["26F"]);
    expect(mockPrisma.staffingCycle.findUnique).toHaveBeenCalledWith({ where: { termId: "t26f" }, select: { id: true } });
    expect(changeSlotOpen).toHaveBeenCalledWith("cycle-26f", "project-bids", false, "u1", undefined);
  });

  it("404s a term code with no staffing round", async () => {
    mockPrisma.staffingCycle.findUnique.mockResolvedValue(null);
    await expect(
      runManageStaffing("u1", { action: "set_slot_published", termCode: "26F", slot: "level-up", published: true } as never),
    ).rejects.toMatchObject({ name: "McpNotFoundError", message: "No staffing round exists for 26F." });
    expect(changeSlotOpen).not.toHaveBeenCalled();
  });

  it("404s an unknown cycleId", async () => {
    mockPrisma.staffingCycle.findUnique.mockResolvedValue(null);
    await expect(
      runManageStaffing("u1", { action: "set_slot_published", cycleId: "gone", slot: "level-up", published: true } as never),
    ).rejects.toMatchObject({ name: "McpNotFoundError" });
  });

  it("needs a cycleId or termCode", async () => {
    await expect(
      runManageStaffing("u1", { action: "set_slot_published", slot: "level-up", published: true } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: expect.stringContaining("cycleId or termCode") });
  });

  it("needs the slot and the action's own field", async () => {
    await expect(
      runManageStaffing("u1", { action: "set_slot_form", cycleId: "c1", formId: "f1" } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: expect.stringContaining("slot") });
    await expect(
      runManageStaffing("u1", { action: "set_slot_published", cycleId: "c1", slot: "level-up" } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: expect.stringContaining("published") });
    await expect(
      runManageStaffing("u1", { action: "set_slot_gate", cycleId: "c1", slot: "level-up" } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: expect.stringContaining("gateAudience") });
  });

  it("set_slot_form connects a form as the caller without moving it by default", async () => {
    await runManageStaffing("u1", { action: "set_slot_form", cycleId: "c1", slot: "project-bids", formId: "f1" } as never);
    expect(changeSlotForm).toHaveBeenCalledWith("c1", "project-bids", "f1", "u1", { allowMove: false });
  });

  it("set_slot_form passes allowMove and reports where the form moved from", async () => {
    vi.mocked(changeSlotForm).mockResolvedValue({ ok: true, movedFrom: "26F Staffing" });
    const out = await runManageStaffing("u1", {
      action: "set_slot_form",
      cycleId: "c1",
      slot: "project-bids",
      formId: "f1",
      allowMove: true,
    } as never);
    expect(out).toEqual({ ok: true, movedFrom: "26F Staffing" });
    expect(changeSlotForm).toHaveBeenCalledWith("c1", "project-bids", "f1", "u1", { allowMove: true });
  });

  it("set_slot_form with an empty formId disconnects the slot", async () => {
    await runManageStaffing("u1", { action: "set_slot_form", cycleId: "c1", slot: "level-up", formId: "" } as never);
    expect(changeSlotForm).toHaveBeenCalledWith("c1", "level-up", "", "u1", { allowMove: false });
  });

  it("surfaces a refused move as invalid", async () => {
    vi.mocked(changeSlotForm).mockResolvedValue({ ok: false, error: "This form is already collecting for 26F Staffing.", status: 409 });
    await expect(
      runManageStaffing("u1", { action: "set_slot_form", cycleId: "c1", slot: "project-bids", formId: "f1" } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: "This form is already collecting for 26F Staffing." });
  });

  it("set_slot_gate locks to an audience, and null turns the lock off", async () => {
    await runManageStaffing("u1", { action: "set_slot_gate", cycleId: "c1", slot: "intent-to-work", gateAudience: "Members" } as never);
    expect(changeSlotLock).toHaveBeenCalledWith("c1", "intent-to-work", "Members", "u1");
    await runManageStaffing("u1", { action: "set_slot_gate", cycleId: "c1", slot: "intent-to-work", gateAudience: null } as never);
    expect(changeSlotLock).toHaveBeenLastCalledWith("c1", "intent-to-work", null, "u1");
  });

  it("passes the request through so opening and closing follow the term form rules", async () => {
    const request = new Request("http://os.test/mcp");
    await runManageStaffing(
      "u1",
      { action: "set_slot_published", cycleId: "c1", slot: "level-up", published: true } as never,
      { request },
    );
    expect(changeSlotOpen).toHaveBeenCalledWith("c1", "level-up", true, "u1", request);
  });

  it("surfaces the past-term lock as invalid", async () => {
    vi.mocked(changeSlotLock).mockResolvedValue({ ok: false, error: "Only the newest term's form can be changed.", status: 409 });
    await expect(
      runManageStaffing("u1", { action: "set_slot_gate", cycleId: "c1", slot: "level-up", gateAudience: null } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: "Only the newest term's form can be changed." });
  });

  it("set_slot_mapping saves the columns as a mapping, in the order given", async () => {
    vi.mocked(saveSlotMapping).mockResolvedValue({ ok: true });
    const columns = [
      { role: "target-domain", label: "Applying In", source: "question", questionKey: "q-domain" },
      { role: "target-level", label: "Applying For", source: "question", questionKey: "q-level" },
      { role: "submitter", label: "Submitted by", source: "builtin", builtin: "submitter" },
    ];
    expect(validate({ action: "set_slot_mapping", termCode: "27W", slot: "level-up", columns })).toBe(true);
    const out = await runManageStaffing("u1", { action: "set_slot_mapping", cycleId: "c1", slot: "level-up", columns } as never);
    expect(out).toEqual({ ok: true });
    expect(saveSlotMapping).toHaveBeenCalledWith(
      "c1",
      "level-up",
      {
        version: 1,
        entries: [
          { role: "target-domain", label: "Applying In", source: "question", questionKey: "q-domain", order: 0 },
          { role: "target-level", label: "Applying For", source: "question", questionKey: "q-level", order: 1 },
          { role: "submitter", label: "Submitted by", source: "builtin", builtin: "submitter", order: 2 },
        ],
      },
      "u1",
    );
  });

  it("set_slot_mapping rejects a malformed column and passes a refused mapping back", async () => {
    await expect(
      runManageStaffing("u1", {
        action: "set_slot_mapping",
        cycleId: "c1",
        slot: "level-up",
        columns: [{ role: "target-level", label: "Applying For", source: "question" }],
      } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: "columns isn't a valid column list." });
    expect(saveSlotMapping).not.toHaveBeenCalled();

    vi.mocked(saveSlotMapping).mockResolvedValue({ ok: false, error: "Bind a form before mapping its columns.", status: 400 });
    await expect(
      runManageStaffing("u1", { action: "set_slot_mapping", cycleId: "c1", slot: "level-up", columns: [] } as never),
    ).rejects.toMatchObject({ name: "McpInvalidError", message: "Bind a form before mapping its columns." });
  });
});
