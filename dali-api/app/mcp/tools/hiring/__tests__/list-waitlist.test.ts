import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/mcp/registry", () => {
  class McpError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.name = "McpError";
      this.status = status;
    }
  }
  class McpNotFoundError extends McpError {
    constructor(message = "Not found") { super(message, 404); this.name = "McpNotFoundError"; }
  }
  class McpForbiddenError extends McpError {
    constructor(message = "Forbidden") { super(message, 403); this.name = "McpForbiddenError"; }
  }
  class McpInvalidError extends McpError {
    constructor(message = "Invalid params") { super(message, 400); this.name = "McpInvalidError"; }
  }
  return { McpError, McpNotFoundError, McpForbiddenError, McpInvalidError };
});

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, getUserRoles: vi.fn() };
});
vi.mock("~/hiring/lib/waitlist.server", () => ({
  listActiveWaitlistEntries: vi.fn(),
}));

import { getUserRoles } from "~/lib/roles";
import { listActiveWaitlistEntries } from "~/hiring/lib/waitlist.server";
import { LIST_WAITLIST_TOOL, runListWaitlist } from "../list-waitlist";

beforeEach(() => vi.clearAllMocks());

const roles = (over: Partial<{ isCore: boolean; isAdmin: boolean }>) =>
  ({ isCore: false, isAdmin: false, ...over }) as Awaited<ReturnType<typeof getUserRoles>>;

const fakeEntry = {
  domainApplicationId: "da1",
  decisionId: "dec1",
  rank: 1,
  savedRank: 1,
  waitlistedAt: new Date("2026-10-01"),
  applicant: {
    userId: "u2",
    firstName: "Bob",
    lastName: "Jones",
    dartmouthEmail: "bob@dartmouth.edu",
    photoUrl: null,
  },
  domain: { id: "dom1", name: "design", displayName: "Design" },
  cycle: { id: "cy1", name: "Fall 2026", applicants: "Students" as const, status: "Completed" },
  startTermId: null,
};

describe("list_waitlist", () => {
  it("requires mcp:read scope", () => {
    expect(LIST_WAITLIST_TOOL.requiredScope).toBe("mcp:read");
  });

  it("throws forbidden for non-Core callers", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(roles({ isCore: false }));
    await expect(runListWaitlist("u1", {})).rejects.toMatchObject({ status: 403 });
    expect(listActiveWaitlistEntries).not.toHaveBeenCalled();
  });

  it("returns waitlist entries for Core callers", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(roles({ isCore: true }));
    vi.mocked(listActiveWaitlistEntries).mockResolvedValue([fakeEntry]);

    const result = (await runListWaitlist("u1", {})) as any;
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ domainApplicationId: "da1", rank: 1 });
    expect(listActiveWaitlistEntries).toHaveBeenCalledWith({ cycleId: undefined });
  });

  it("passes cycleId filter when provided", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(roles({ isCore: true }));
    vi.mocked(listActiveWaitlistEntries).mockResolvedValue([]);

    await runListWaitlist("u1", { cycleId: "cy1" });
    expect(listActiveWaitlistEntries).toHaveBeenCalledWith({ cycleId: "cy1" });
  });

  it("hides Core-cycle waitlisters from non-Admin Core members (A2)", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(roles({ isCore: true, isAdmin: false }));
    const coreEntry = { ...fakeEntry, cycle: { ...fakeEntry.cycle, applicants: "LabMembers" as const } };
    vi.mocked(listActiveWaitlistEntries).mockResolvedValue([fakeEntry, coreEntry]);

    const result = (await runListWaitlist("u1", {})) as any;
    expect(result.entries).toHaveLength(1);
    expect(result.page.total).toBe(1);
    expect(result.entries[0].cycle.applicants).toBe("Students");
  });

  it("shows Core-cycle waitlisters to Admins (A2)", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(roles({ isCore: true, isAdmin: true }));
    const coreEntry = { ...fakeEntry, cycle: { ...fakeEntry.cycle, applicants: "LabMembers" as const } };
    vi.mocked(listActiveWaitlistEntries).mockResolvedValue([fakeEntry, coreEntry]);

    const result = (await runListWaitlist("u1", {})) as any;
    expect(result.entries).toHaveLength(2);
  });

  it("returns an object and walks pages with the cursor", async () => {
    vi.mocked(getUserRoles).mockResolvedValue(roles({ isCore: true }));
    const entries = ["a", "b", "c"].map((id) => ({ ...fakeEntry, domainApplicationId: id }));
    vi.mocked(listActiveWaitlistEntries).mockResolvedValue(entries);

    const first = (await runListWaitlist("u1", { limit: 2 })) as any;
    expect(first.entries.map((e: any) => e.domainApplicationId)).toEqual(["a", "b"]);
    expect(first.page).toMatchObject({ hasMore: true, total: 3 });
    const second = (await runListWaitlist("u1", { limit: 2, cursor: first.page.nextCursor })) as any;
    expect(second.entries.map((e: any) => e.domainApplicationId)).toEqual(["c"]);
    expect(second.page).toMatchObject({ hasMore: false, nextCursor: null });
  });
});
