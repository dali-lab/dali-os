import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({
  isCurrentMember: vi.fn(),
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
import { isCore, isCurrentMember } from "~/lib/roles";
import {
  addGroupMember,
  createGroup,
  deleteGroup,
  removeGroupMember,
  setGroupArchived,
} from "~/members/lib/group-definitions.server";
import { action, loader } from "~/members/routes/members.groups";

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
  vi.mocked(isCurrentMember).mockResolvedValue(true);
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
  const PER_GROUP: [string, Record<string, string>][] = [
    ["delete-group", { groupId: "g1" }],
    ["archive-group", { groupId: "g1" }],
    ["unarchive-group", { groupId: "g1" }],
    ["add-member", { groupId: "g1", userId: "c" }],
    ["remove-member", { groupId: "g1", userId: "a" }],
  ];
  const WRITES = [createGroup, deleteGroup, setGroupArchived, addGroupMember, removeGroupMember];
  const crew = (staticMemberIds: string[]) =>
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ type: "Static", systemKey: null, name: "Crew", staticMemberIds });

  it.each([["create-group", { name: "Crew", memberIds: "a" }] as const, ...PER_GROUP])(
    "refuses %s from someone who isn't a current member",
    async (intent, fields) => {
      vi.mocked(isCurrentMember).mockResolvedValue(false);
      crew([ACTOR, "a", "b"]);
      expect(((await run({ intent, ...fields })) as Response).status).toBe(403);
      for (const write of WRITES) expect(write).not.toHaveBeenCalled();
    },
  );

  it.each(PER_GROUP)("refuses %s on a group the member isn't in", async (intent, fields) => {
    vi.mocked(isCore).mockResolvedValue(false);
    crew(["a", "b"]);
    expect(((await run({ intent, ...fields })) as Response).status).toBe(403);
    for (const write of WRITES) expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ["delete-group", deleteGroup],
    ["archive-group", setGroupArchived],
    ["unarchive-group", setGroupArchived],
    ["add-member", addGroupMember],
    ["remove-member", removeGroupMember],
  ] as const)("lets a member who isn't Core %s on a group they're in", async (intent, write) => {
    vi.mocked(isCore).mockResolvedValue(false);
    crew([ACTOR, "a", "b"]);
    const fields = PER_GROUP.find(([i]) => i === intent)![1];
    await run({ intent, ...fields });
    expect(write).toHaveBeenCalled();
  });

  it("lets a member who isn't Core create a group", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await run({ intent: "create-group", name: "Crew", memberIds: "a,b" });
    expect(createGroup).toHaveBeenCalled();
  });

  it("create-group goes through createGroup", async () => {
    await run({ intent: "create-group", name: "Crew", memberIds: "a,b" });
    expect(createGroup).toHaveBeenCalledWith({ name: "Crew", staticMemberIds: ["a", "b"], boundTermIds: [], ...ctx });
  });

  it("delete-group goes through deleteGroup with the name", async () => {
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ type: "Static", systemKey: null, name: "Crew", staticMemberIds: ["a"] });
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
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ type: "Static", systemKey: null, staticMemberIds: ["a"] });
    await run({ intent, groupId: "g1" });
    expect(setGroupArchived).toHaveBeenCalledWith({ groupId: "g1", archived, ...ctx });
  });

  it("add-member goes through addGroupMember and skips an existing member", async () => {
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ type: "Static", systemKey: null, staticMemberIds: ["a"] });
    await run({ intent: "add-member", groupId: "g1", userId: "b" });
    expect(addGroupMember).toHaveBeenCalledWith({ groupId: "g1", memberId: "b", staticMemberIds: ["a"], ...ctx });
    vi.mocked(addGroupMember).mockClear();
    await run({ intent: "add-member", groupId: "g1", userId: "a" });
    expect(addGroupMember).not.toHaveBeenCalled();
  });

  it("remove-member goes through removeGroupMember and skips a non-member", async () => {
    mockPrisma.groupDefinition.findUnique.mockResolvedValue({ type: "Static", systemKey: null, staticMemberIds: ["a", "b"] });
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

describe("members.groups loader", () => {
  it("sends someone who isn't a current member back to People", async () => {
    vi.mocked(isCurrentMember).mockResolvedValue(false);
    const res = (await loader({
      request: new Request("http://localhost/members/groups"),
      params: {},
      context: {},
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/members");
  });
});
