import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { emit } from "~/lib/events/emit.server";
import { mockedPrisma } from "~/test-utils/prisma";
import {
  listLegacyProjects,
  listRoleOptions,
  loadRolesRound,
  loadRolesView,
  saveOverallRoles,
  setLegacyRole,
  skipRole,
  unsetLegacyRole,
} from "../legacy-roles.server";

const db = mockedPrisma();

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.domain.findFirst.mockResolvedValue({ id: "d1" } as never);
  db.projectAssignment.findMany.mockReset();
  db.projectAssignment.findMany.mockResolvedValue([] as never);
  db.projectAssignment.count.mockResolvedValue(1 as never);
  db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: [] } as never);
  db.user.update.mockResolvedValue({} as never);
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
    db.projectAssignment.count.mockResolvedValue(0 as never);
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

describe("role tokens on the user", () => {
  it("remembers the role it set on a project and the role as one of the alum's roles", async () => {
    db.projectAssignment.findMany.mockResolvedValueOnce([{ id: "a1", termId: "t1" }] as never).mockResolvedValueOnce([] as never);
    await setLegacyRole("u1", "p1", "d1");
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { alumniConfirmedFields: ["legacyrole:p1:d1", "legacyterms:p1:t1", "roleopt:d1"] },
    });
  });

  it("changes a role picked earlier by moving its rows from the previous role, not only from Legacy", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["legacyrole:p1:d1", "roleopt:d1"] } as never);
    db.projectAssignment.findMany.mockImplementation((async (args: { where: { domainId?: string }; select: { id?: boolean } }) =>
      args.select.id && args.where.domainId === "d1" ? [{ id: "a1", termId: "t1" }] : []) as never);
    await setLegacyRole("u1", "p1", "d2");
    expect(db.projectAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", projectId: "p1", domainId: "d1" } }),
    );
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { alumniConfirmedFields: ["roleopt:d1", "legacyrole:p1:d2", "legacyterms:p1:t1", "roleopt:d2"] },
    });
  });

  it("moves only the terms it moved before when changing a role on a partly Legacy project", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["legacyrole:p1:d1", "legacyterms:p1:t2", "roleopt:d1"] } as never);
    db.projectAssignment.findMany.mockImplementation((async (args: { where: { domainId?: string; termId?: { in: string[] } }; select: { id?: boolean } }) =>
      args.select.id && args.where.domainId === "d1" ? [{ id: "a2", termId: "t2" }] : []) as never);
    await setLegacyRole("u1", "p1", "d2");
    expect(db.projectAssignment.findMany).toHaveBeenCalledWith({
      where: { userId: "u1", projectId: "p1", domainId: "d1", termId: { in: ["t2"] } },
      select: { id: true, termId: true },
    });
    expect(db.projectAssignment.count).toHaveBeenCalledWith({
      where: { userId: "u1", projectId: "p1", domainId: "d1", termId: { in: ["t2"] } },
    });
    expect(db.projectAssignment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a2"] }, userId: "u1" },
      data: { domainId: "d2" },
    });
    expect(db.user.update.mock.calls.at(-1)![0].data.alumniConfirmedFields).toContain("legacyterms:p1:t2");
  });

  it("keeps the tracked terms when the same role is picked again", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["legacyrole:p1:d1", "legacyterms:p1:t2", "roleopt:d1"] } as never);
    db.projectAssignment.findMany.mockResolvedValue([] as never);
    await setLegacyRole("u1", "p1", "d1");
    expect(db.user.update.mock.calls.at(-1)![0].data.alumniConfirmedFields).toEqual([
      "roleopt:d1",
      "legacyrole:p1:d1",
      "legacyterms:p1:t2",
    ]);
  });

  it("puts back only the terms it moved when a role on a partly Legacy project is unset", async () => {
    db.user.findUnique.mockResolvedValue({
      alumniConfirmedFields: ["legacyrole:p1:d1", "legacyterms:p1:t2", "legacyauto:p1", "roleopt:d1"],
    } as never);
    db.projectAssignment.findMany.mockResolvedValueOnce([{ id: "a2", termId: "t2" }] as never).mockResolvedValueOnce([] as never);
    await unsetLegacyRole("u1", "p1");
    expect(db.projectAssignment.findMany).toHaveBeenNthCalledWith(1, {
      where: { userId: "u1", projectId: "p1", domainId: "d1", termId: { in: ["t2"] } },
      select: { id: true, termId: true },
    });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { alumniConfirmedFields: ["roleopt:d1"] } });
  });

  it("clears the auto-filled mark when the alum picks a role on a project", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["legacyrole:p1:d1", "legacyterms:p1:t1", "legacyauto:p1", "roleopt:d1"] } as never);
    db.projectAssignment.findMany.mockResolvedValue([] as never);
    await setLegacyRole("u1", "p1", "d1");
    expect(db.user.update.mock.calls.at(-1)![0].data.alumniConfirmedFields).not.toContain("legacyauto:p1");
  });

  it("puts a project back on Legacy when its role is unset", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["legacyrole:p1:d1", "roleopt:d1"] } as never);
    db.projectAssignment.findMany.mockResolvedValueOnce([{ id: "a1", termId: "t1" }] as never).mockResolvedValueOnce([] as never);
    await unsetLegacyRole("u1", "p1");
    expect(db.projectAssignment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a1"] }, userId: "u1" },
      data: { domainId: "domain_legacy" },
    });
    expect(db.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { alumniConfirmedFields: ["roleopt:d1"] } });
  });

  it("does nothing when the alum never set a role on the project", async () => {
    await unsetLegacyRole("u1", "p1");
    expect(db.projectAssignment.updateMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("loadRolesView", () => {
  const setup = (tokens: string[]) => {
    db.domain.findMany.mockResolvedValue([
      { id: "d1", displayName: "design" },
      { id: "d2", displayName: "development" },
      { id: "d3", displayName: "product" },
    ] as never);
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: tokens } as never);
    db.coreAssignment.findMany.mockResolvedValue([
      { term: { code: "24S", sortKey: 10 } },
      { term: { code: "24X", sortKey: 11 } },
      { term: { code: "25S", sortKey: 13 } },
    ] as never);
    db.term.findMany.mockResolvedValue([10, 11, 12, 13].map((sortKey) => ({ sortKey })) as never);
    db.projectAssignment.findMany.mockResolvedValue([
      { domainId: "d1", project: { id: "p1", name: "Habitat" }, domain: { displayName: "design" }, term: { code: "22F", sortKey: 2 } },
      { domainId: "domain_legacy", project: { id: "p2", name: "Hood AR" }, domain: { displayName: "Legacy" }, term: { code: "23W", sortKey: 3 } },
      { domainId: "d2", project: { id: "p3", name: "Rauner" }, domain: { displayName: "development" }, term: { code: "23S", sortKey: 4 } },
    ] as never);
  };

  it("starts with roles already on record selected and locked, plus the roles the alum added", async () => {
    setup(["roleopt:d3", "legacyrole:p3:d2", "roleopt:d2"]);
    const view = await loadRolesView("u1");
    expect(view.fixed).toEqual(["d1"]);
    expect(view.selected).toEqual(["d1", "d2", "d3"]);
    expect(view.options.map((o) => o.label)).toEqual(["Design", "Development", "Product"]);
  });

  it("lists every project by term with title case roles, and only Legacy or alum picked rows are editable", async () => {
    setup(["legacyrole:p3:d2", "roleopt:d2"]);
    const { rows } = await loadRolesView("u1");
    expect(rows).toEqual([
      { projectId: "p1", name: "Habitat", terms: ["22F"], domainId: null, role: "Design", editable: false },
      { projectId: "p2", name: "Hood AR", terms: ["23W"], domainId: null, role: null, editable: true },
      { projectId: "p3", name: "Rauner", terms: ["23S"], domainId: "d2", role: null, editable: true },
    ]);
  });

  it("keeps the recorded role on a project that is partly Legacy, without counting the alum's own pick", async () => {
    setup(["legacyrole:p1:d2", "roleopt:d2"]);
    db.projectAssignment.findMany.mockResolvedValue([
      { domainId: "d1", project: { id: "p1", name: "Habitat" }, domain: { displayName: "design" }, term: { code: "22F", sortKey: 2 } },
      { domainId: "d2", project: { id: "p1", name: "Habitat" }, domain: { displayName: "development" }, term: { code: "23W", sortKey: 3 } },
      { domainId: "domain_legacy", project: { id: "p1", name: "Habitat" }, domain: { displayName: "Legacy" }, term: { code: "23S", sortKey: 4 } },
    ] as never);
    const { rows } = await loadRolesView("u1");
    expect(rows).toEqual([
      { projectId: "p1", name: "Habitat", terms: ["22F", "23W", "23S"], domainId: "d2", role: "Design", editable: true },
    ]);
  });

  it("lists a project's terms in term order whatever order the rows come back in", async () => {
    setup([]);
    db.projectAssignment.findMany.mockResolvedValue([
      { domainId: "d1", termId: "t3", project: { id: "p1", name: "Discovery" }, domain: { displayName: "design" }, term: { code: "20X", sortKey: 9 } },
      { domainId: "d1", termId: "t1", project: { id: "p1", name: "Discovery" }, domain: { displayName: "design" }, term: { code: "19F", sortKey: 7 } },
      { domainId: "d1", termId: "t2", project: { id: "p1", name: "Discovery" }, domain: { displayName: "design" }, term: { code: "20W", sortKey: 8 } },
    ] as never);
    const { rows } = await loadRolesView("u1");
    expect(rows[0].terms).toEqual(["19F", "20W", "20X"]);
  });

  it("keeps a recorded role on record after the alum picks the same role for the project's Legacy terms", async () => {
    setup(["legacyrole:p1:d1", "legacyterms:p1:t2", "roleopt:d1"]);
    db.projectAssignment.findMany.mockResolvedValue([
      { domainId: "d1", termId: "t1", project: { id: "p1", name: "Habitat" }, domain: { displayName: "design" }, term: { code: "22F", sortKey: 2 } },
      { domainId: "d1", termId: "t2", project: { id: "p1", name: "Habitat" }, domain: { displayName: "design" }, term: { code: "23W", sortKey: 3 } },
    ] as never);
    const view = await loadRolesView("u1");
    expect(view.fixed).toEqual(["d1"]);
    expect(view.rows).toEqual([
      { projectId: "p1", name: "Habitat", terms: ["22F", "23W"], domainId: "d1", role: "Design", editable: true },
    ]);
  });

  it("groups consecutive Core terms into one line", async () => {
    setup([]);
    expect((await loadRolesView("u1")).coreLine).toBe("Core, 24S to 24X, 25S");
  });

  it("only reads Standard projects", async () => {
    setup([]);
    await loadRolesView("u1");
    expect(db.projectAssignment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", project: { kind: "Standard" } } }),
    );
  });
});

describe("saveOverallRoles", () => {
  const options = [
    { id: "d1", displayName: "design" },
    { id: "d2", displayName: "development" },
  ];
  beforeEach(() => {
    db.domain.findMany.mockResolvedValue(options as never);
    db.coreAssignment.findMany.mockResolvedValue([] as never);
    db.term.findMany.mockResolvedValue([] as never);
  });

  it("rejects a role that is not offered", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: [] } as never);
    await expect(saveOverallRoles("u1", ["dx"])).rejects.toMatchObject({ status: 400 });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("stores the roles and marks the question answered", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: [] } as never);
    await saveOverallRoles("u1", ["d1", "d2"]);
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { alumniConfirmedFields: ["roles", "roleopt:d1", "roleopt:d2"] },
    });
  });

  it("gives every Legacy project the role without asking when only one role is picked", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: [] } as never);
    db.projectAssignment.findMany.mockImplementation((async (args: { distinct?: string[]; where: { domainId?: unknown } }) => {
      if (args.distinct) return [{ projectId: "p1" }, { projectId: "p2" }];
      if (args.where.domainId === "domain_legacy") return [{ id: "a1", termId: "t1" }];
      return [];
    }) as never);
    await saveOverallRoles("u1", ["d1"]);
    const events = vi.mocked(emit).mock.calls.map((c) => (c[1] as { data: { projectId: string; domainId: string } }).data);
    expect(events).toEqual([
      expect.objectContaining({ projectId: "p1", domainId: "d1" }),
      expect.objectContaining({ projectId: "p2", domainId: "d1" }),
    ]);
  });

  it("marks the projects it filled in for a single role", async () => {
    let tokens: string[] = [];
    db.user.findUnique.mockImplementation((async () => ({ alumniConfirmedFields: tokens })) as never);
    db.user.update.mockImplementation((async (args: { data: { alumniConfirmedFields: string[] } }) => {
      tokens = args.data.alumniConfirmedFields;
      return {};
    }) as never);
    db.projectAssignment.findMany.mockImplementation((async (args: { distinct?: string[]; where: { domainId?: unknown } }) => {
      if (args.distinct) return [{ projectId: "p1" }, { projectId: "p2" }];
      if (args.where.domainId === "domain_legacy") return [{ id: "a1", termId: "t1" }];
      return [];
    }) as never);
    await saveOverallRoles("u1", ["d1"]);
    expect(tokens).toEqual(expect.arrayContaining(["legacyrole:p1:d1", "legacyrole:p2:d1", "legacyauto:p1", "legacyauto:p2"]));
  });

  it("puts filled-in projects back to unset when a second role is added, and keeps the ones the alum picked", async () => {
    let tokens = ["roles", "roleopt:d1", "legacyrole:p1:d1", "legacyterms:p1:t1", "legacyauto:p1", "legacyrole:p2:d1", "legacyterms:p2:t2"];
    db.user.findUnique.mockImplementation((async () => ({ alumniConfirmedFields: tokens })) as never);
    db.user.update.mockImplementation((async (args: { data: { alumniConfirmedFields: string[] } }) => {
      tokens = args.data.alumniConfirmedFields;
      return {};
    }) as never);
    db.projectAssignment.findMany.mockImplementation((async (args: { where: { projectId?: string; domainId?: unknown } }) =>
      args.where.domainId === "d1" ? [{ id: `a-${args.where.projectId}`, termId: "t" }] : []) as never);
    await saveOverallRoles("u1", ["d1", "d2"]);
    expect(db.projectAssignment.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ["a-p1"] }, userId: "u1" },
      data: { domainId: "domain_legacy" },
    });
    expect(tokens).not.toContain("legacyrole:p1:d1");
    expect(tokens).not.toContain("legacyauto:p1");
    expect(tokens).toContain("legacyrole:p2:d1");
  });

  it("sets a project back to unset when its role is removed from the overall list", async () => {
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["roles", "roleopt:d1", "roleopt:d2", "legacyrole:p1:d2"] } as never);
    db.projectAssignment.findMany.mockImplementation((async (args: { where: { domainId?: unknown } }) =>
      args.where.domainId === "d2" ? [{ id: "a1", termId: "t1" }] : []) as never);
    await saveOverallRoles("u1", ["d1"]);
    expect(db.projectAssignment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a1"] }, userId: "u1" },
      data: { domainId: "domain_legacy" },
    });
    const written = db.user.update.mock.calls.at(-1)![0].data.alumniConfirmedFields as string[];
    expect(written).toContain("roleopt:d1");
    expect(written).not.toContain("roleopt:d2");
  });
});

describe("skipRole and the pending round", () => {
  it("stores a skip on the avatar as role:<projectId>", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue({ userId: "u1" } as never);
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 } as never);
    expect(await skipRole("u1", "p1")).toBe(true);
    expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({
      where: { userId: "u1", NOT: { skippedFields: { has: "role:p1" } } },
      data: { skippedFields: { push: "role:p1" } },
    });
  });

  it("refuses to store a skip without an avatar", async () => {
    db.pixelAvatar.findUnique.mockResolvedValue(null as never);
    expect(await skipRole("u1", "p1")).toBe(false);
  });

  const legacyRows = [
    { project: { id: "p1", name: "Habitat" }, term: { code: "20F", sortKey: 1 } },
    { project: { id: "p2", name: "Hood" }, term: { code: "21W", sortKey: 2 } },
  ];
  const prime = () => {
    db.domain.findMany.mockResolvedValue([
      { id: "d1", displayName: "design" },
      { id: "d2", displayName: "development" },
    ] as never);
    db.coreAssignment.findMany.mockResolvedValue([] as never);
    db.term.findMany.mockResolvedValue([] as never);
    db.user.findUnique.mockResolvedValue({ alumniConfirmedFields: ["roleopt:d1"] } as never);
    db.projectAssignment.findMany.mockImplementation((async (args: { where: { domainId?: unknown } }) =>
      args.where.domainId === "domain_legacy" ? legacyRows : []) as never);
  };

  it("has no round until the history list was reviewed", async () => {
    prime();
    expect(await loadRolesRound("u1", { tokens: [], skipped: [] })).toBeNull();
  });

  it("asks the overall roles first, then each project that is left, with the total", async () => {
    prime();
    const overall = await loadRolesRound("u1", { tokens: ["history-reviewed"], skipped: [] });
    expect(overall).toMatchObject({ phase: "overall", selected: ["d1"] });
    const project = await loadRolesRound("u1", { tokens: ["history-reviewed", "roles"], skipped: ["role:p1"] });
    expect(project).toMatchObject({ phase: "project", total: 2 });
    expect(project?.projects.map((p) => p.projectId)).toEqual(["p2"]);
    expect(project && "options" in project && project.options.map((o) => o.id)).toEqual(["d1"]);
  });

  it("has no round once every project is skipped or the history is confirmed", async () => {
    prime();
    expect(await loadRolesRound("u1", { tokens: ["history-reviewed", "roles"], skipped: ["role:p1", "role:p2"] })).toBeNull();
    expect(await loadRolesRound("u1", { tokens: ["history-reviewed", "history"], skipped: [] })).toBeNull();
  });
});
