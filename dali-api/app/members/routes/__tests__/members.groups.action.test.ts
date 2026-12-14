import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({
  canViewForms: vi.fn(),
  isCore: vi.fn(),
  currentTermMemberWhere: vi.fn(),
}));
vi.mock("~/members/lib/group-definitions.server", () => ({
  createGroup: vi.fn(),
  deleteGroup: vi.fn(),
  setGroupArchived: vi.fn(),
  addGroupMember: vi.fn(),
  removeGroupMember: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { canViewForms, isCore } from "~/lib/roles";
import {
  addGroupMember,
  createGroup,
  deleteGroup,
  removeGroupMember,
  setGroupArchived,
} from "~/members/lib/group-definitions.server";
import { action } from "~/members/routes/members.groups";

const ACTOR = "actor-1";
const mockPrisma = prisma as any;

function run(body: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) fd.append(k, v);
  return action({
    request: new Request("http://localhost/members/groups", { method: "POST", body: fd }),
    params: {},
    context: {},
  } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: ACTOR } } as any);
  vi.mocked(canViewForms).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(true);
  mockPrisma.term = { findMany: vi.fn().mockResolvedValue([]) };
  mockPrisma.groupDefinition = {
    create: vi.fn().mockResolvedValue({ id: "g1" }),
    findUnique: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
});

const ctx = { actorId: ACTOR, request: expect.any(Request) };

describe("members.groups action", () => {
  it.each([
    ["create-group", { name: "Crew", memberIds: "a" }],
    ["delete-group", { groupId: "g1" }],
    ["archive-group", { groupId: "g1" }],
    ["unarchive-group", { groupId: "g1" }],
    ["add-member", { groupId: "g1", userId: ACTOR }],
    ["remove-member", { groupId: "g1", userId: "a" }],
  ])("refuses %s from an instructor who is not Core", async (intent, fields) => {
    vi.mocked(isCore).mockResolvedValue(false);
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({
      type: "Static",
      systemKey: null,
      name: "Crew",
      staticMemberIds: ["a", "b"],
    });
    const res = (await run({ intent, ...fields })) as Response;
    expect(res.status).toBe(403);
    for (const write of [createGroup, deleteGroup, setGroupArchived, addGroupMember, removeGroupMember]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it("create-group goes through createGroup", async () => {
    await run({ intent: "create-group", name: "Crew", memberIds: "a,b" });
    expect(createGroup).toHaveBeenCalledWith({ name: "Crew", staticMemberIds: ["a", "b"], boundTermIds: [], ...ctx });
  });

  it("delete-group goes through deleteGroup with the name", async () => {
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ systemKey: null, name: "Crew" });
    await run({ intent: "delete-group", groupId: "g1" });
    expect(deleteGroup).toHaveBeenCalledWith({ groupId: "g1", name: "Crew", ...ctx });
  });

  it("does not delete a system group", async () => {
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ systemKey: "core", name: "Core" });
    await run({ intent: "delete-group", groupId: "g1" });
    expect(deleteGroup).not.toHaveBeenCalled();
  });

  it.each([
    ["archive-group", true],
    ["unarchive-group", false],
  ])("%s goes through setGroupArchived with archived=%s", async (intent, archived) => {
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ systemKey: null });
    await run({ intent, groupId: "g1" });
    expect(setGroupArchived).toHaveBeenCalledWith({ groupId: "g1", archived, ...ctx });
  });

  it("add-member goes through addGroupMember and skips an existing member", async () => {
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ type: "Static", staticMemberIds: ["a"] });
    await run({ intent: "add-member", groupId: "g1", userId: "b" });
    expect(addGroupMember).toHaveBeenCalledWith({ groupId: "g1", memberId: "b", staticMemberIds: ["a"], ...ctx });
    vi.mocked(addGroupMember).mockClear();
    await run({ intent: "add-member", groupId: "g1", userId: "a" });
    expect(addGroupMember).not.toHaveBeenCalled();
  });

  it("remove-member goes through removeGroupMember and skips a non-member", async () => {
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ type: "Static", staticMemberIds: ["a", "b"] });
    await run({ intent: "remove-member", groupId: "g1", userId: "b" });
    expect(removeGroupMember).toHaveBeenCalledWith({
      groupId: "g1",
      memberId: "b",
      staticMemberIds: ["a", "b"],
      ...ctx,
    });
    vi.mocked(removeGroupMember).mockClear();
    await run({ intent: "remove-member", groupId: "g1", userId: "zzz" });
    expect(removeGroupMember).not.toHaveBeenCalled();
  });
});
