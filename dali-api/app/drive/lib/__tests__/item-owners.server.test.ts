import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { page: { findMany: vi.fn() }, projectFile: { findMany: vi.fn() }, user: { findMany: vi.fn() } },
}));

import { prisma } from "~/lib/db.server";
import { withOwnerNames } from "../item-owners.server";

const db = prisma as any;
const it1 = (type: string, id: string) => ({ type, id, title: id, parentFolderId: null }) as never;
const scope = (id: string, items: unknown[]) => ({ id, label: id, iconEmoji: null, items }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  db.page.findMany.mockResolvedValue([]);
  db.projectFile.findMany.mockResolvedValue([]);
  db.user.findMany.mockResolvedValue([]);
});

describe("withOwnerNames", () => {
  it("names creators for pages and uploaders for files across every scope, with one read each", async () => {
    db.page.findMany.mockResolvedValue([{ id: "d1", createdById: "u1" }, { id: "f1", createdById: "u2" }]);
    db.projectFile.findMany.mockResolvedValue([{ id: "x1", currentVersion: { uploadedById: "u1" } }]);
    db.user.findMany.mockResolvedValue([{ id: "u1", firstName: "Ada", lastName: "Lovelace" }, { id: "u2", firstName: "Bo", lastName: "Kim" }]);
    const out = await withOwnerNames([scope("lab", [it1("doc", "d1"), it1("file", "x1")]), scope("core", [it1("folder", "f1")])]);
    expect(out[0].items.map((i) => i.ownerName)).toEqual(["Ada Lovelace", "Ada Lovelace"]);
    expect(out[1].items[0].ownerName).toBe("Bo Kim");
    expect(db.page.findMany).toHaveBeenCalledTimes(1);
    expect(db.projectFile.findMany).toHaveBeenCalledTimes(1);
    expect(db.user.findMany).toHaveBeenCalledTimes(1);
    expect(db.page.findMany.mock.calls[0][0].where.id.in.sort()).toEqual(["d1", "f1"]);
  });

  it("leaves items with no known owner as they are, and reads nothing for an empty listing", async () => {
    const out = await withOwnerNames([scope("lab", [it1("doc", "d1")])]);
    expect(out[0].items[0]).not.toHaveProperty("ownerName");
    db.page.findMany.mockClear();
    await withOwnerNames([scope("lab", [])]);
    expect(db.page.findMany).not.toHaveBeenCalled();
    expect(db.user.findMany).toHaveBeenCalledTimes(0);
  });
});
