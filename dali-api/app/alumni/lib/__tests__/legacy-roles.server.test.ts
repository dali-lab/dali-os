import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit } from "~/lib/events/emit.server";
import { mockedPrisma } from "~/test-utils/prisma";
import { listLegacyProjects, listRoleOptions, setLegacyRole } from "../legacy-roles.server";

const db = mockedPrisma();

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.domain.findFirst.mockResolvedValue({ id: "d1" } as never);
  db.projectAssignment.findMany.mockResolvedValue([] as never);
  db.projectAssignment.deleteMany.mockResolvedValue({ count: 0 } as never);
  db.projectAssignment.updateMany.mockResolvedValue({ count: 0 } as never);
});

describe("listRoleOptions", () => {
  it("offers active domains that are not system or intern programs, by display name, never Legacy", async () => {
    db.domain.findMany.mockResolvedValue([{ id: "d1", displayName: "Design" }] as never);
    expect(await listRoleOptions()).toEqual([{ id: "d1", label: "Design" }]);
    expect(db.domain.findMany).toHaveBeenCalledWith({
      where: { active: true, isSystem: false, isInternProgram: false, id: { not: "domain_legacy" } },
      orderBy: { displayName: "asc" },
      select: { id: true, displayName: true },
    });
  });
});

describe("listLegacyProjects", () => {
  it("looks only at the user's Legacy rows and groups terms by project", async () => {
    db.projectAssignment.findMany.mockResolvedValue([
      { project: { id: "p1", name: "Habitat" }, term: { code: "20F", sortKey: 1 } },
      { project: { id: "p2", name: "Hood" }, term: { code: "21W", sortKey: 2 } },
      { project: { id: "p1", name: "Habitat" }, term: { code: "21S", sortKey: 3 } },
    ] as never);
    expect(await listLegacyProjects("u1")).toEqual([
      { projectId: "p1", name: "Habitat", terms: ["20F", "21S"] },
      { projectId: "p2", name: "Hood", terms: ["21W"] },
    ]);
    expect(db.projectAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", domainId: "domain_legacy" } }),
    );
  });
});

describe("setLegacyRole", () => {
  it("moves the user's Legacy rows for the project onto the picked domain across terms", async () => {
    db.projectAssignment.findMany
      .mockResolvedValueOnce([
        { id: "a1", termId: "t1" },
        { id: "a2", termId: "t2" },
      ] as never)
      .mockResolvedValueOnce([] as never);
    await setLegacyRole("u1", "p1", "d1");
    expect(db.projectAssignment.findMany).toHaveBeenNthCalledWith(1, {
      where: { userId: "u1", projectId: "p1", domainId: "domain_legacy" },
      select: { id: true, termId: true },
    });
    expect(db.projectAssignment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a1", "a2"] }, userId: "u1" },
      data: { domainId: "d1" },
    });
    expect(db.projectAssignment.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes the Legacy row instead where the picked domain already exists for that term", async () => {
    db.projectAssignment.findMany
      .mockResolvedValueOnce([
        { id: "a1", termId: "t1" },
        { id: "a2", termId: "t2" },
      ] as never)
      .mockResolvedValueOnce([{ termId: "t1" }] as never);
    await setLegacyRole("u1", "p1", "d1");
    expect(db.projectAssignment.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["a1"] }, userId: "u1" } });
    expect(db.projectAssignment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a2"] }, userId: "u1" },
      data: { domainId: "d1" },
    });
  });

  it("emits alumni.legacy_role.set for the alum with the number of rows moved", async () => {
    db.projectAssignment.findMany
      .mockResolvedValueOnce([
        { id: "a1", termId: "t1" },
        { id: "a2", termId: "t2" },
      ] as never)
      .mockResolvedValueOnce([{ termId: "t1" }] as never);
    await setLegacyRole("u1", "p1", "d1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "alumni.legacy_role.set",
      entityId: "u1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", domainId: "d1", moved: 1 },
    });
  });

  it("emits nothing when the write throws", async () => {
    db.projectAssignment.findMany.mockResolvedValueOnce([{ id: "a1", termId: "t1" }] as never);
    db.projectAssignment.updateMany.mockRejectedValue(new Error("boom"));
    await expect(setLegacyRole("u1", "p1", "d1")).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    db.projectAssignment.findMany.mockResolvedValueOnce([{ id: "a1", termId: "t1" }] as never);
    await setLegacyRole("u1", "p1", "d1", db as never);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("runs the lookups and writes in one transaction", async () => {
    db.projectAssignment.findMany.mockResolvedValueOnce([{ id: "a1", termId: "t1" }] as never);
    await setLegacyRole("u1", "p1", "d1");
    expect(db.$transaction).toHaveBeenCalledTimes(1);
  });

  it("only offers domains that are active, not system, not intern programs", async () => {
    db.projectAssignment.findMany.mockResolvedValueOnce([{ id: "a1", termId: "t1" }] as never);
    await setLegacyRole("u1", "p1", "d1");
    expect(db.domain.findFirst).toHaveBeenCalledWith({
      where: { id: "d1", active: true, isSystem: false, isInternProgram: false },
      select: { id: true },
    });
  });

  it("rejects a domain that is system, intern, inactive or unknown", async () => {
    db.domain.findFirst.mockResolvedValue(null);
    await expect(setLegacyRole("u1", "p1", "dx")).rejects.toMatchObject({ status: 400 });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("rejects Legacy as the pick", async () => {
    db.domain.findFirst.mockResolvedValue({ id: "domain_legacy" } as never);
    await expect(setLegacyRole("u1", "p1", "domain_legacy")).rejects.toMatchObject({ status: 400 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a project that has no Legacy row for this user and writes nothing", async () => {
    await expect(setLegacyRole("u1", "p1", "d1")).rejects.toMatchObject({ status: 400 });
    expect(db.projectAssignment.updateMany).not.toHaveBeenCalled();
    expect(db.projectAssignment.deleteMany).not.toHaveBeenCalled();
  });

  it("scopes every write to the caller", async () => {
    db.projectAssignment.findMany
      .mockResolvedValueOnce([{ id: "a1", termId: "t1" }] as never)
      .mockResolvedValueOnce([{ termId: "t1" }] as never);
    await setLegacyRole("u9", "p1", "d1");
    expect(db.projectAssignment.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: expect.objectContaining({ userId: "u9" }) }),
    );
    expect(db.projectAssignment.deleteMany).toHaveBeenCalledWith({ where: expect.objectContaining({ userId: "u9" }) });
  });
});
