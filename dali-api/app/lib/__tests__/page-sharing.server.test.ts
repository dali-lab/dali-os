import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    groupDefinition: { findMany: vi.fn(), findUnique: vi.fn() },
    pageShare: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    user: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/layout-cache.server", () => ({ invalidateFavoritesForShares: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({
  listVisibleGroupIdsForUser: vi.fn().mockResolvedValue([]),
  resolveGroupMembers: vi.fn().mockResolvedValue([]),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { invalidateFavoritesForShares } from "~/lib/layout-cache.server";
import { listVisibleGroupIdsForUser } from "~/lib/groups.server";
import { elevatedRolesWithheld, runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import {
  permissionAtLeast,
  sharePermissionFor,
  groupIdsForUser,
  addPageShare,
  removePageShare,
  SharePrincipalError,
} from "../page-sharing.server";

const m = prisma as any;

// Shaped as listVisibleGroupIdsForUser returns — groupIdsForUser reads only id + archivedAt.
const memberGroup = (id: string, archivedAt: string | null = null) => ({ id, archivedAt }) as any;

beforeEach(() => {
  vi.resetAllMocks();
  m.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m));
  vi.mocked(emit).mockResolvedValue(undefined);
  m.pageShare.findMany.mockResolvedValue([]);
  vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([]);
});

describe("permissionAtLeast", () => {
  it("orders View < Comment < Edit < FullAccess", () => {
    expect(permissionAtLeast("Edit", "Comment")).toBe(true);
    expect(permissionAtLeast("FullAccess", "Edit")).toBe(true);
    expect(permissionAtLeast("View", "Comment")).toBe(false);
    expect(permissionAtLeast("Comment", "Comment")).toBe(true);
  });
});

describe("sharePermissionFor", () => {
  it("returns null when there are no matching shares", async () => {
    m.pageShare.findMany.mockResolvedValue([]);
    expect(await sharePermissionFor("p1", "u1")).toBeNull();
  });

  it("returns the highest tier among direct and group shares", async () => {
    m.pageShare.findMany.mockResolvedValue([
      { permission: "View" },
      { permission: "Edit" },
      { permission: "Comment" },
    ]);
    expect(await sharePermissionFor("p1", "u1")).toBe("Edit");
  });

  it("includes the user's groups in the lookup", async () => {
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([memberGroup("g1")]);
    m.pageShare.findMany.mockResolvedValue([{ permission: "Comment" }]);
    expect(await sharePermissionFor("p1", "u1")).toBe("Comment");
    const where = m.pageShare.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain("g1");
  });

  it("excludes manually-archived groups from the lookup", async () => {
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([
      memberGroup("g-archived", "2020-01-01T00:00:00.000Z"),
    ]);
    m.pageShare.findMany.mockResolvedValue([]);
    expect(await sharePermissionFor("p1", "u1")).toBeNull();
    const where = m.pageShare.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).not.toContain("g-archived");
  });
});

describe("groupIdsForUser request memoization", () => {
  // Deriving the user's groups is per-user, but getPageAccess re-derives it once
  // per page. A shared request must collapse it to a single derivation, or the
  // sidebar Favorites/Recents read pays it per page (the dominant navigation-TTFB
  // cost; perf review Aug 2026).
  beforeEach(() => {
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([memberGroup("g1")]);
    m.pageShare.findMany.mockResolvedValue([]);
  });

  it("derives group membership once across many calls sharing a request", async () => {
    const req = new Request("http://localhost/x");
    await Promise.all(Array.from({ length: 20 }, () => groupIdsForUser("u1", req)));
    expect(listVisibleGroupIdsForUser).toHaveBeenCalledTimes(1);
  });

  it("sharePermissionFor over many pages resolves groups once with a shared request", async () => {
    const req = new Request("http://localhost/x");
    await Promise.all(
      Array.from({ length: 14 }, (_, i) => sharePermissionFor(`page-${i}`, "u1", req)),
    );
    expect(listVisibleGroupIdsForUser).toHaveBeenCalledTimes(1);
    // still one pageShare lookup per (distinct) page
    expect(m.pageShare.findMany).toHaveBeenCalledTimes(14);
  });

  it("derives again for a member-only caller sharing the request, so role groups never carry over", async () => {
    const req = new Request("http://localhost/x");
    vi.mocked(listVisibleGroupIdsForUser).mockImplementation(async () =>
      elevatedRolesWithheld() ? [memberGroup("g-term")] : [memberGroup("g-term"), memberGroup("g-core")],
    );
    expect(await groupIdsForUser("u1", req)).toEqual(["g-term", "g-core"]);
    expect(await runWithoutElevatedRoles(() => groupIdsForUser("u1", req))).toEqual(["g-term"]);
    expect(await groupIdsForUser("u1", req)).toEqual(["g-term", "g-core"]);
  });

  it("without a request each call re-derives", async () => {
    await groupIdsForUser("u1");
    await groupIdsForUser("u1");
    expect(listVisibleGroupIdsForUser).toHaveBeenCalledTimes(2);
  });
});

describe("addPageShare upsert", () => {
  beforeEach(() => {
    m.user.findUnique.mockResolvedValue({ id: "u1" });
  });

  it("creates a new share (changed, not alreadyShared)", async () => {
    m.pageShare.findUnique.mockResolvedValue(null);
    const res = await addPageShare("p1", "actor", "User", "u1", "Edit");
    expect(res).toEqual({ ok: true, alreadyShared: false, changed: true });
    expect(m.pageShare.create).toHaveBeenCalledWith({
      data: { pageId: "p1", principalType: "User", principalId: "u1", permission: "Edit", createdById: "actor" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "document.shared",
      entityId: "p1",
      actor: { kind: "member", userId: "actor" },
      data: { principalType: "User", principalId: "u1", permission: "Edit" },
      request: undefined,
    });
  });

  it("emits nothing and writes nothing when the share write throws", async () => {
    m.pageShare.findUnique.mockResolvedValue(null);
    m.pageShare.create.mockRejectedValue(new Error("boom"));
    await expect(addPageShare("p1", "actor", "User", "u1", "Edit")).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    m.pageShare.findUnique.mockResolvedValue(null);
    const tx = { pageShare: { create: vi.fn() } } as any;
    await addPageShare("p1", "actor", "User", "u1", "Edit", tx);
    expect(tx.pageShare.create).toHaveBeenCalled();
    expect(m.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "document.shared" }));
  });

  it("is a no-op when re-adding at the same level", async () => {
    m.pageShare.findUnique.mockResolvedValue({ id: "s1", permission: "View" });
    const res = await addPageShare("p1", "actor", "User", "u1", "View");
    expect(res).toEqual({ ok: true, alreadyShared: true, changed: false });
    expect(m.pageShare.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("updates the level when re-adding at a different tier (changed)", async () => {
    m.pageShare.findUnique.mockResolvedValue({ id: "s1", permission: "View" });
    const res = await addPageShare("p1", "actor", "User", "u1", "Edit");
    expect(res).toEqual({ ok: true, alreadyShared: true, changed: true });
    expect(m.pageShare.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { permission: "Edit" } });
    expect(emit).toHaveBeenCalledWith(m, expect.objectContaining({ type: "document.shared" }));
  });

  it("rejects an unknown user principal", async () => {
    m.user.findUnique.mockResolvedValue(null);
    await expect(addPageShare("p1", "actor", "User", "ghost", "View")).rejects.toBeInstanceOf(
      SharePrincipalError,
    );
  });
});

describe("removePageShare", () => {
  it("deletes the grant scoped to the page and emits document.unshared", async () => {
    m.pageShare.findFirst.mockResolvedValue({ principalType: "Group", principalId: "g1" });
    expect(await removePageShare("p1", "s1", "actor")).toBe(true);
    expect(m.pageShare.deleteMany).toHaveBeenCalledWith({ where: { id: "s1", pageId: "p1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "document.unshared",
      entityId: "p1",
      actor: { kind: "member", userId: "actor" },
      data: { principalType: "Group", principalId: "g1" },
      request: undefined,
    });
  });

  it("drops the page from the removed principal's cached sidebar", async () => {
    m.pageShare.findFirst.mockResolvedValue({ principalType: "User", principalId: "u1" });
    await removePageShare("p1", "s1", "actor");
    expect(invalidateFavoritesForShares).toHaveBeenCalledWith([{ principalType: "User", principalId: "u1" }]);
  });

  it("keeps the cached sidebar when the delete fails", async () => {
    m.pageShare.findFirst.mockResolvedValue({ principalType: "User", principalId: "u1" });
    m.pageShare.deleteMany.mockRejectedValue(new Error("boom"));
    await expect(removePageShare("p1", "s1", "actor")).rejects.toThrow("boom");
    expect(invalidateFavoritesForShares).not.toHaveBeenCalled();
  });

  it("does nothing for a stale share id", async () => {
    m.pageShare.findFirst.mockResolvedValue(null);
    expect(await removePageShare("p1", "stale", "actor")).toBe(false);
    expect(m.pageShare.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the delete throws", async () => {
    m.pageShare.findFirst.mockResolvedValue({ principalType: "User", principalId: "u1" });
    m.pageShare.deleteMany.mockRejectedValue(new Error("boom"));
    await expect(removePageShare("p1", "s1", "actor")).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
