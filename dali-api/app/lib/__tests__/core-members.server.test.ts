import { describe, it, expect, vi, beforeEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({ prismaMock: { coreAssignment: { findMany: vi.fn() } } }));
vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/roles", () => ({ getCoreAccessTermIds: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => (v ? `signed:${v}` : null)) }));

import { listActiveCoreMembers } from "../core-members.server";
import { getCoreAccessTermIds } from "~/lib/roles";

beforeEach(() => {
  prismaMock.coreAssignment.findMany.mockReset();
  vi.mocked(getCoreAccessTermIds).mockReset();
});

describe("listActiveCoreMembers", () => {
  it("returns nobody when no Core term is open", async () => {
    vi.mocked(getCoreAccessTermIds).mockResolvedValue([]);
    expect(await listActiveCoreMembers()).toEqual([]);
    expect(prismaMock.coreAssignment.findMany).not.toHaveBeenCalled();
  });

  it("returns each Core member once, sorted by name, with a resolved photo", async () => {
    vi.mocked(getCoreAccessTermIds).mockResolvedValue(["term-1"]);
    prismaMock.coreAssignment.findMany.mockResolvedValue([
      { userId: "u-grace", user: { firstName: "Grace", lastName: "Hopper", daliEmail: null, photoUrl: null } },
      { userId: "u-ada", user: { firstName: "Ada", lastName: "Lovelace", daliEmail: null, photoUrl: "uploads/ada.png" } },
    ]);
    expect(await listActiveCoreMembers()).toEqual([
      { userId: "u-ada", name: "Ada Lovelace", photoUrl: "signed:uploads/ada.png" },
      { userId: "u-grace", name: "Grace Hopper", photoUrl: null },
    ]);
    expect(prismaMock.coreAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { termId: { in: ["term-1"] } }, distinct: ["userId"] }),
    );
  });
});
