import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/groups.server", () => ({
  listAllGroups: vi.fn(),
}));

vi.mock("~/lib/roles", () => ({ isCurrentMember: vi.fn() }));

import { listAllGroups } from "~/lib/groups.server";
import { isCurrentMember } from "~/lib/roles";
import { runListGroups, LIST_GROUPS_TOOL } from "~/mcp/tools/list-groups";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCurrentMember).mockResolvedValue(true);
});

const ACTIVE_GROUP = {
  id: "g1",
  name: "Core",
  type: "Dynamic" as const,
  dynamicQuery: "core",
  systemKey: "core",
  memberIds: ["u1", "u2"],
  archived: false,
  archivedAt: null,
  boundTermIds: [],
  createdById: null,
};
const ARCHIVED_GROUP = {
  ...ACTIVE_GROUP,
  id: "g2",
  name: "Old project group",
  archived: true,
  archivedAt: "2025-01-01T00:00:00.000Z",
};

describe("list_groups", () => {
  it("requires the mcp:read scope", () => {
    expect(LIST_GROUPS_TOOL.requiredScope).toBe("mcp:read");
  });

  it("refuses a caller who isn't a current member, like the web groups page", async () => {
    vi.mocked(isCurrentMember).mockResolvedValue(false);
    vi.mocked(listAllGroups).mockResolvedValue([ACTIVE_GROUP]);
    await expect(runListGroups("alum", {})).rejects.toMatchObject({ status: 403 });
    expect(isCurrentMember).toHaveBeenCalledWith("alum");
    expect(listAllGroups).not.toHaveBeenCalled();
  });

  it("lists every group, not just the caller's own", async () => {
    // A second group the caller is not a member of — it must still be returned.
    const OTHER_GROUP = { ...ACTIVE_GROUP, id: "g3", name: "Staff", memberIds: ["u9"] };
    vi.mocked(listAllGroups).mockResolvedValue([ACTIVE_GROUP, OTHER_GROUP]);
    const out = await runListGroups("u1", {});
    expect(out.groups.map((g) => g.id)).toEqual(["g1", "g3"]);
  });

  it("hides archived groups by default", async () => {
    vi.mocked(listAllGroups).mockResolvedValue([ACTIVE_GROUP, ARCHIVED_GROUP]);
    const out = await runListGroups("u1", {});
    expect(out.groups.map((g) => g.id)).toEqual(["g1"]);
    expect(out.groups[0]).toMatchObject({
      id: "g1",
      name: "Core",
      type: "Dynamic",
      memberCount: 2,
      archived: false,
    });
  });

  it("includes archived groups when requested", async () => {
    vi.mocked(listAllGroups).mockResolvedValue([ACTIVE_GROUP, ARCHIVED_GROUP]);
    const out = await runListGroups("u1", { includeArchived: true });
    expect(out.groups.map((g) => g.id)).toEqual(["g1", "g2"]);
  });

  it("omits memberIds by default and keeps memberCount", async () => {
    vi.mocked(listAllGroups).mockResolvedValue([ACTIVE_GROUP]);
    const out = await runListGroups("u1", {});
    expect(out.groups[0]).not.toHaveProperty("memberIds");
    expect(out.groups[0].memberCount).toBe(2);
  });

  it("returns the memberIds roster when includeMemberIds is set", async () => {
    vi.mocked(listAllGroups).mockResolvedValue([ACTIVE_GROUP]);
    const out = await runListGroups("u1", { includeMemberIds: true });
    expect(out.groups[0].memberIds).toEqual(["u1", "u2"]);
  });

  it("pages after the archived filter, with a total over the filtered list", async () => {
    const g = (id: string, archived = false) => ({ ...ACTIVE_GROUP, id, archived });
    vi.mocked(listAllGroups).mockResolvedValue([g("a"), g("x", true), g("b"), g("c")]);
    const first = await runListGroups("u1", { limit: 2 });
    expect(first.groups.map((x) => x.id)).toEqual(["a", "b"]);
    expect(first.page).toMatchObject({ hasMore: true, total: 3 });
    const second = await runListGroups("u1", { limit: 2, cursor: first.page.nextCursor! });
    expect(second.groups.map((x) => x.id)).toEqual(["c"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it("rejects a bad cursor", async () => {
    vi.mocked(listAllGroups).mockResolvedValue([ACTIVE_GROUP]);
    await expect(runListGroups("u1", { cursor: "nope" })).rejects.toThrow(/Invalid cursor/);
  });
});
