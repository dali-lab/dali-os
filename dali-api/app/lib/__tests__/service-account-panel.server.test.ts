import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  prisma: {
    apiKey: { groupBy: vi.fn() },
    user: { findMany: vi.fn() },
    project: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/db.server", () => db);
const accounts = vi.hoisted(() => ({ listServiceAccounts: vi.fn() }));
vi.mock("~/lib/service-accounts.server", () => accounts);

import { loadServiceAccountFormOptions, loadServiceAccountRows } from "~/lib/service-account-panel.server";
import { policyLabel } from "~/lib/service-account-policy";
import { ACTIVE_LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";

beforeEach(() => vi.clearAllMocks());

describe("policyLabel", () => {
  it("reads the way the list does", () => {
    expect(policyLabel("member_read", null)).toBe("Member · Read");
    expect(policyLabel("public_site", null)).toBe("Public site");
    expect(policyLabel("project", "Atlas")).toBe("Project · Atlas");
  });
});

describe("loadServiceAccountRows", () => {
  it("adds when each account's keys were last used and flags turned-off accounts", async () => {
    accounts.listServiceAccounts.mockResolvedValue([
      {
        id: "a1",
        name: "Lab kiosk",
        description: "TV",
        policy: "member_read",
        projectId: null,
        projectName: null,
        responsibleUserId: "u1",
        responsibleName: "Ada Lovelace",
        disabledAt: null,
        activeKeyCount: 1,
        webhookCount: 1,
      },
      {
        id: "a2",
        name: "Old bot",
        description: "",
        policy: "public_site",
        projectId: null,
        projectName: null,
        responsibleUserId: "u1",
        responsibleName: "Ada Lovelace",
        disabledAt: new Date(),
        activeKeyCount: 0,
        webhookCount: 0,
      },
    ]);
    const used = new Date("2026-12-04T10:00:00Z");
    db.prisma.apiKey.groupBy.mockResolvedValue([{ serviceAccountId: "a1", _max: { lastUsedAt: used } }]);

    const rows = await loadServiceAccountRows("admin-1");

    expect(accounts.listServiceAccounts).toHaveBeenCalledWith("admin-1");
    expect(rows[0]).toMatchObject({ id: "a1", disabled: false, keyCount: 1, webhookCount: 1, lastActiveAt: used.toISOString() });
    expect(rows[1]).toMatchObject({ id: "a2", disabled: true, lastActiveAt: null });
  });
});

describe("loadServiceAccountFormOptions", () => {
  it("offers current members by name and every project", async () => {
    db.prisma.user.findMany.mockResolvedValue([{ id: "u1", firstName: "Ada", lastName: "Lovelace", photoUrl: "uploads/ada" }]);
    db.prisma.project.findMany.mockResolvedValue([{ id: "p1", name: "Atlas" }]);
    expect(await loadServiceAccountFormOptions()).toEqual({
      members: [{ id: "u1", name: "Ada Lovelace", photoUrl: "signed:uploads/ada" }],
      projects: [{ id: "p1", name: "Atlas" }],
    });
    expect(db.prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: ACTIVE_LAB_MEMBER_WHERE }));
  });
});
