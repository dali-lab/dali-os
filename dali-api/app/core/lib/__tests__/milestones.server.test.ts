import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = {
  id: string;
  termId: string;
  week: number;
  kind: "Milestone" | "Plan";
  title: string;
  notes: string | null;
  notesDoc?: unknown;
  dueOn?: Date | null;
  position: number;
  showOnProjects?: boolean;
  createdAt: number;
  owners: string[];
  groups?: string[];
  projects?: string[];
};

const s = vi.hoisted(() => ({
  rows: [] as Row[],
  terms: [] as { id: string; code: string; year: number; season: string; sortKey: number }[],
  core: [] as { userId: string; termId: string }[],
  seq: 0,
  audit: vi.fn(),
  createTask: vi.fn(),
  pages: [] as unknown[],
  DbNull: Symbol("DbNull"),
  groups: [] as { id: string; name: string; archived?: boolean; dynamicQuery?: string | null }[],
  projects: [] as { id: string; name: string; termIds: string[] }[],
  items: [] as { id: string; milestoneId: string; title: string; position: number; doneAt?: Date | null }[],
  checks: [] as { itemId: string; projectId: string }[],
}));

const stored = (v: unknown) => (v === s.DbNull ? null : v);

function matches(r: Row, where: Record<string, unknown> = {}): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (k === "OR") return (v as Record<string, unknown>[]).some((w) => matches(r, w));
    if (k === "projects") return (r.projects ?? []).includes((v as { some: { projectId: string } }).some.projectId);
    return (r as never)[k] === v;
  });
}

function checklistOf(milestoneId: string, checksFor?: string) {
  return s.items
    .filter((i) => i.milestoneId === milestoneId)
    .sort((a, b) => a.position - b.position)
    .map((i) => ({
      id: i.id,
      title: i.title,
      doneAt: i.doneAt ?? null,
      checks: s.checks
        .filter((c) => c.itemId === i.id && (checksFor === undefined || c.projectId === checksFor))
        .map(({ projectId }) => ({ projectId })),
    }));
}

function present(r: Row, checksFor?: string) {
  const checklist = checklistOf(r.id, checksFor);
  return {
    ...r,
    checklist,
    _count: { checklist: checklist.length },
    owners: r.owners.map((id) => ({ userId: id, user: { id, firstName: id, lastName: null, daliEmail: null } })),
    groups: (r.groups ?? []).map((id) => ({ groupId: id, group: { id, name: s.groups.find((g) => g.id === id)?.name ?? id } })),
    projects: (r.projects ?? []).map((id) => ({ projectId: id, project: { id, name: s.projects.find((p) => p.id === id)?.name ?? id } })),
  };
}

const coreMilestone = {
  findMany: vi.fn(async ({ where, orderBy, select }: { where?: Record<string, unknown>; orderBy?: unknown; distinct?: string[]; select?: any } = {}) => {
    let out = s.rows.filter((r) => matches(r, where));
    out = [...out].sort((a, b) => a.week - b.week || a.position - b.position || a.createdAt - b.createdAt);
    void orderBy;
    const checksFor = select?.checklist?.select?.checks?.where?.projectId;
    return out.map((r) => present(r, checksFor));
  }),
  findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
    const r = s.rows.find((x) => x.id === where.id);
    return r ? present(r) : null;
  }),
  findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
    const out = s.rows.filter((r) => matches(r, where)).sort((a, b) => b.position - a.position);
    return out[0] ? present(out[0]) : null;
  }),
  create: vi.fn(async ({ data }: { data: Record<string, any> }) => {
    const row: Row = {
      id: `m${++s.seq}`,
      termId: data.termId,
      week: data.week,
      kind: data.kind,
      title: data.title,
      notes: data.notes ?? null,
      notesDoc: stored(data.notesDoc) ?? null,
      dueOn: data.dueOn ?? null,
      position: data.position,
      showOnProjects: data.showOnProjects ?? false,
      createdAt: s.seq,
      owners: (data.owners?.create ?? []).map((o: { userId: string }) => o.userId),
      groups: (data.groups?.create ?? []).map((o: { groupId: string }) => o.groupId),
      projects: (data.projects?.create ?? []).map((o: { projectId: string }) => o.projectId),
    };
    s.rows.push(row);
    return present(row);
  }),
  update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => {
    const r = s.rows.find((x) => x.id === where.id)!;
    for (const k of ["title", "notes", "notesDoc", "dueOn", "position", "week", "kind", "showOnProjects"]) if (k in data) (r as any)[k] = stored(data[k]);
    if (data.owners?.create) r.owners = data.owners.create.map((o: { userId: string }) => o.userId);
    if (data.groups?.create) r.groups = data.groups.create.map((o: { groupId: string }) => o.groupId);
    if (data.projects?.create) r.projects = data.projects.create.map((o: { projectId: string }) => o.projectId);
    return present(r);
  }),
  delete: vi.fn(async ({ where }: { where: { id: string } }) => {
    s.rows = s.rows.filter((r) => r.id !== where.id);
  }),
};

const prisma = {
  coreMilestone,
  coreMilestoneChecklistItem: {
    create: vi.fn(async ({ data }: { data: { milestoneId: string; title: string; position: number } }) => {
      const item = { id: `i${++s.seq}`, ...data };
      s.items.push(item);
      return item;
    }),
    findUnique: vi.fn(async ({ where, select }: { where: { id: string }; select: any }) => {
      const item = s.items.find((i) => i.id === where.id);
      const r = item && s.rows.find((x) => x.id === item.milestoneId);
      if (!item || !r) return null;
      const projectId = select.milestone.select.projects?.where?.projectId;
      return {
        id: item.id,
        milestone: {
          id: r.id,
          termId: r.termId,
          showOnProjects: r.showOnProjects ?? false,
          projects: (r.projects ?? []).filter((p) => projectId === undefined || p === projectId).map((p) => ({ projectId: p })),
        },
      };
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: { title?: string; doneAt?: Date | null } }) => {
      Object.assign(s.items.find((i) => i.id === where.id)!, data);
    }),
    delete: vi.fn(async ({ where }: { where: { id: string } }) => {
      s.items = s.items.filter((i) => i.id !== where.id);
    }),
    deleteMany: vi.fn(async ({ where }: { where: { milestoneId: string } }) => {
      s.items = s.items.filter((i) => i.milestoneId !== where.milestoneId);
    }),
  },
  coreMilestoneCheck: {
    upsert: vi.fn(async ({ create }: { create: { itemId: string; projectId: string } }) => {
      if (!s.checks.some((c) => c.itemId === create.itemId && c.projectId === create.projectId)) s.checks.push(create);
    }),
    deleteMany: vi.fn(async ({ where }: { where: { itemId: string; projectId: string } }) => {
      s.checks = s.checks.filter((c) => !(c.itemId === where.itemId && c.projectId === where.projectId));
    }),
  },
  coreMilestoneOwner: {
    deleteMany: vi.fn(async ({ where }: { where: { milestoneId: string } }) => {
      const r = s.rows.find((x) => x.id === where.milestoneId);
      if (r) r.owners = [];
    }),
  },
  coreMilestoneGroup: {
    deleteMany: vi.fn(async ({ where }: { where: { milestoneId: string } }) => {
      const r = s.rows.find((x) => x.id === where.milestoneId);
      if (r) r.groups = [];
    }),
  },
  coreMilestoneProject: {
    deleteMany: vi.fn(async ({ where }: { where: { milestoneId: string } }) => {
      const r = s.rows.find((x) => x.id === where.milestoneId);
      if (r) r.projects = [];
    }),
  },
  page: {
    findMany: vi.fn(async (_args?: unknown) => s.pages),
  },
  groupDefinition: {
    findMany: vi.fn(async ({ where }: { where?: { id?: { in: string[] } } } = {}) =>
      s.groups
        .filter((g) => !where?.id || where.id.in.includes(g.id))
        .map((g) => ({ id: g.id, name: g.name, archivedAt: g.archived ? new Date() : null, boundTermIds: [], dynamicQuery: g.dynamicQuery ?? null })),
    ),
  },
  project: {
    findMany: vi.fn(
      async ({ where }: { where: { id?: { in: string[] }; projectTerms: { some: { termId: string } } } }) =>
        s.projects
          .filter((p) => (!where.id || where.id.in.includes(p.id)) && p.termIds.includes(where.projectTerms.some.termId))
          .map((p) => ({ id: p.id, name: p.name })),
    ),
  },
  term: {
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => s.terms.find((t) => t.id === where.id) ?? null),
    findMany: vi.fn(async ({ where }: { where: { sortKey: { lt: number } } }) =>
      s.terms.filter((t) => t.sortKey < where.sortKey.lt),
    ),
  },
  coreAssignment: {
    findMany: vi.fn(async ({ where }: { where: { termId: string; userId?: { in: string[] } } }) =>
      s.core
        .filter((c) => c.termId === where.termId && (!where.userId || where.userId.in.includes(c.userId)))
        .map(({ userId }) => ({ userId })),
    ),
  },
  $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
};

vi.mock("~/lib/db.server", () => ({ get prisma() { return prisma; }, Prisma: { DbNull: s.DbNull } }));
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: s.audit,
}));
vi.mock("~/lib/groups.server", () => ({
  loadGroupArchiveContext: async () => ({}),
  isGroupArchived: (g: { archivedAt: Date | null }) => g.archivedAt !== null,
}));
vi.mock("~/projects/lib/core-board.server", () => ({
  getCoreBoardProject: async () => ({ id: "coreBoard", name: "Core" }),
}));
vi.mock("~/projects/lib/task-create.server", () => {
  class TaskCreateError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return { TaskCreateError, createTask: s.createTask };
});
vi.mock("~/lib/core-members.server", () => ({
  personName: (u: { firstName: string | null }) => u.firstName ?? "Unknown",
}));

import {
  MilestoneError,
  createMilestone,
  deleteMilestone,
  fillTermFromPreviousTerm,
  getTermMilestones,
  MAX_NOTES_DOC_BYTES,
  listAudienceOptions,
  listCoreMembersForTerm,
  listShowOnProjectsMilestones,
  moveMilestone,
  updateMilestone,
  addChecklistItem,
  clearChecklist,
  removeChecklistItem,
  renameChecklistItem,
  setChecklistCheck,
  setChecklistDone,
  addMilestoneToTaskboard,
  listCoreMeetingNotes,
} from "~/core/lib/milestones.server";

const actor = { userId: "admin1" };

function seed(termId: string, week: number, kind: "Milestone" | "Plan", titles: string[], owners: string[] = []) {
  titles.forEach((title, position) =>
    s.rows.push({
      id: `${termId}-${week}-${kind}-${title}`,
      termId,
      week,
      kind,
      title,
      notes: "old notes",
      position,
      createdAt: ++s.seq,
      owners,
    }),
  );
}

const section = (termId: string, week: number, kind: string) =>
  s.rows
    .filter((r) => r.termId === termId && r.week === week && r.kind === kind)
    .sort((a, b) => a.position - b.position)
    .map((r) => r.title);

const findTerm = prisma.term.findUnique;

beforeEach(() => {
  prisma.term.findUnique = findTerm;
  s.rows = [];
  s.items = [];
  s.checks = [];
  s.seq = 0;
  s.groups = [
    { id: "gDesign", name: "Design" },
    { id: "gOld", name: "Old", archived: true },
    { id: "gProj", name: "Wiki team", dynamicQuery: "project:pWiki" },
  ];
  s.projects = [
    { id: "pWiki", name: "Wiki", termIds: ["t26F", "t26X"] },
    { id: "pMap", name: "Map", termIds: ["t26F"] },
    { id: "pOld", name: "Old app", termIds: ["t26X"] },
  ];
  s.core = ["t26F", "t26X"].flatMap((termId) => [{ userId: "ada", termId }, { userId: "bo", termId }]);
  s.terms = [
    { id: "t26F", code: "26F", year: 2026, season: "F", sortKey: 264 },
    { id: "t26X", code: "26X", year: 2026, season: "X", sortKey: 263 },
    { id: "t25F", code: "25F", year: 2025, season: "F", sortKey: 254 },
    { id: "t25W", code: "25W", year: 2025, season: "W", sortKey: 251 },
  ];
  s.audit.mockClear();
});

describe("createMilestone", () => {
  it("appends to the end of the week's section and logs it", async () => {
    seed("t26F", 2, "Milestone", ["a", "b"]);
    const item = await createMilestone({ termId: "t26F", week: 2, title: " c " }, actor);
    expect(item.title).toBe("c");
    expect(section("t26F", 2, "Milestone")).toEqual(["a", "b", "c"]);
    expect(s.audit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "core.milestone.created",
      entityId: item.id,
      actor: { kind: "member", userId: "admin1" },
      data: { termId: "t26F", week: 2, kind: "Milestone" },
      request: undefined,
    });
  });

  it("keeps the two kinds' positions separate", async () => {
    seed("t26F", 2, "Milestone", ["a", "b"]);
    await createMilestone({ termId: "t26F", week: 2, kind: "Plan", title: "p" }, actor);
    expect(s.rows.find((r) => r.title === "p")!.position).toBe(0);
  });

  it("rejects a week outside 0 to 10 and a blank title", async () => {
    await expect(createMilestone({ termId: "t26F", week: 11, title: "x" }, actor)).rejects.toThrow(MilestoneError);
    await expect(createMilestone({ termId: "t26F", week: -1, title: "x" }, actor)).rejects.toThrow(MilestoneError);
    await expect(createMilestone({ termId: "t26F", week: 1, title: "  " }, actor)).rejects.toThrow(MilestoneError);
    expect(s.rows).toHaveLength(0);
  });

  it("rejects an owner who isn't Core that term", async () => {
    await expect(
      createMilestone({ termId: "t26F", week: 1, title: "x", ownerIds: ["ada", "stranger"] }, actor),
    ).rejects.toThrow("Owners must be current Core members");
    expect(s.rows).toHaveLength(0);
  });

  it("rejects an owner who was Core in an earlier term but not this one", async () => {
    s.core.push({ userId: "cy", termId: "t26X" });
    await expect(
      createMilestone({ termId: "t26F", week: 1, title: "x", ownerIds: ["cy"] }, actor),
    ).rejects.toThrow("Owners must be current Core members");
  });

  it("stores Core owners", async () => {
    const item = await createMilestone({ termId: "t26F", week: 1, title: "x", ownerIds: ["ada"] }, actor);
    expect(item.owners).toEqual([{ id: "ada", name: "ada" }]);
  });
});

describe("updateMilestone", () => {
  it("deletes the row when the title is cleared and closes the gap", async () => {
    seed("t26F", 2, "Milestone", ["a", "b", "c"]);
    const result = await updateMilestone({ id: "t26F-2-Milestone-a", title: "  " }, actor);
    expect(result).toEqual({ deleted: true });
    expect(section("t26F", 2, "Milestone")).toEqual(["b", "c"]);
    expect(s.rows.map((r) => r.position)).toEqual([0, 1]);
  });

  it("moves an item to the end of the other section when its kind changes", async () => {
    seed("t26F", 2, "Milestone", ["a", "b", "c"]);
    seed("t26F", 2, "Plan", ["p1"]);
    await updateMilestone({ id: "t26F-2-Milestone-a", kind: "Plan" }, actor);
    expect(section("t26F", 2, "Plan")).toEqual(["p1", "a"]);
    expect(section("t26F", 2, "Milestone")).toEqual(["b", "c"]);
  });

  it("rejects non-Core owners and unknown ids", async () => {
    seed("t26F", 2, "Milestone", ["a"]);
    await expect(updateMilestone({ id: "t26F-2-Milestone-a", ownerIds: ["stranger"] }, actor)).rejects.toThrow(
      MilestoneError,
    );
    await expect(updateMilestone({ id: "nope", title: "x" }, actor)).rejects.toMatchObject({ status: 404 });
  });

  it("keeps an owner and a project the item already has after they leave, but adds no new ones", async () => {
    seed("t26F", 2, "Milestone", ["a"], ["gone"]);
    const id = "t26F-2-Milestone-a";
    s.rows[0].projects = ["pLeft"];
    await updateMilestone({ id, ownerIds: ["gone", "ada"], projectIds: ["pLeft"] }, actor);
    expect(s.rows[0]).toMatchObject({ owners: ["gone", "ada"], projects: ["pLeft"] });
    await expect(updateMilestone({ id, ownerIds: ["gone", "stranger"] }, actor)).rejects.toThrow("Owners must be current Core members");
    await expect(updateMilestone({ id, projectIds: ["pLeft", "pOther"] }, actor)).rejects.toThrow("Projects must run this term");
    expect(s.rows[0]).toMatchObject({ owners: ["gone", "ada"], projects: ["pLeft"] });
  });

  it("replaces owners, and an empty list means the whole lab", async () => {
    seed("t26F", 2, "Milestone", ["a"], ["ada"]);
    await updateMilestone({ id: "t26F-2-Milestone-a", ownerIds: ["bo"] }, actor);
    expect(s.rows[0].owners).toEqual(["bo"]);
    await updateMilestone({ id: "t26F-2-Milestone-a", ownerIds: [] }, actor);
    expect(s.rows[0].owners).toEqual([]);
  });
});

describe("moveMilestone", () => {
  it("reorders within a section", async () => {
    seed("t26F", 2, "Milestone", ["a", "b", "c"]);
    await moveMilestone({ id: "t26F-2-Milestone-c", toWeek: 2, toPosition: 0 }, actor);
    expect(section("t26F", 2, "Milestone")).toEqual(["c", "a", "b"]);
  });

  it("appends in the target week and closes the gap in the source", async () => {
    seed("t26F", 2, "Milestone", ["a", "b", "c"]);
    seed("t26F", 5, "Milestone", ["x"]);
    await moveMilestone({ id: "t26F-2-Milestone-a", toWeek: 5 }, actor);
    expect(section("t26F", 5, "Milestone")).toEqual(["x", "a"]);
    expect(section("t26F", 2, "Milestone")).toEqual(["b", "c"]);
    expect(s.rows.filter((r) => r.week === 2).map((r) => r.position)).toEqual([0, 1]);
  });

  it("rejects another term, a bad week and an unknown id", async () => {
    seed("t26F", 2, "Milestone", ["a"]);
    await expect(moveMilestone({ id: "t26F-2-Milestone-a", toWeek: 3, termId: "t25F" }, actor)).rejects.toThrow(
      "within its term",
    );
    await expect(moveMilestone({ id: "t26F-2-Milestone-a", toWeek: 11 }, actor)).rejects.toThrow(MilestoneError);
    await expect(moveMilestone({ id: "nope", toWeek: 1 }, actor)).rejects.toMatchObject({ status: 404 });
    expect(s.rows[0].week).toBe(2);
  });
});

describe("deleteMilestone", () => {
  it("deletes, closes the gap and logs", async () => {
    seed("t26F", 2, "Plan", ["a", "b"]);
    await deleteMilestone("t26F-2-Plan-a", actor);
    expect(section("t26F", 2, "Plan")).toEqual(["b"]);
    expect(s.rows[0].position).toBe(0);
    expect(s.audit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "core.milestone.deleted",
      entityId: "t26F-2-Plan-a",
      actor: { kind: "member", userId: "admin1" },
      data: { termId: "t26F", week: 2, kind: "Plan" },
      request: undefined,
    });
  });
});

describe("fillTermFromPreviousTerm", () => {
  it("copies both kinds from the previous term into empty weeks only, in order, with empty notes", async () => {
    seed("t26X", 1, "Milestone", ["m1", "m2"], ["ada"]);
    seed("t26X", 1, "Plan", ["p1"]);
    seed("t26X", 2, "Milestone", ["skip"]);
    seed("t26F", 2, "Milestone", ["existing"]);
    seed("t25F", 1, "Milestone", ["older"]);
    const result = await fillTermFromPreviousTerm("t26F", actor);
    expect(result).toEqual({ copied: 3 });
    expect(section("t26F", 1, "Milestone")).toEqual(["m1", "m2"]);
    expect(section("t26F", 1, "Plan")).toEqual(["p1"]);
    expect(section("t26F", 2, "Milestone")).toEqual(["existing"]);
    const copied = s.rows.filter((r) => r.termId === "t26F" && r.week === 1);
    expect(copied.every((r) => r.notes === null)).toBe(true);
    expect(copied.find((r) => r.title === "m1")!.owners).toEqual(["ada"]);
  });

  it("carries the show on projects flag across", async () => {
    seed("t26X", 1, "Milestone", ["m1"]);
    s.rows[0]!.showOnProjects = true;
    await fillTermFromPreviousTerm("t26F", actor);
    expect(s.rows.find((r) => r.termId === "t26F")!.showOnProjects).toBe(true);
  });

  it("adds nothing when run again", async () => {
    seed("t26X", 1, "Milestone", ["m1"]);
    await fillTermFromPreviousTerm("t26F", actor);
    const before = s.rows.length;
    expect(await fillTermFromPreviousTerm("t26F", actor)).toEqual({ copied: 0 });
    expect(s.rows).toHaveLength(before);
  });

  it("drops owners who aren't Core this term", async () => {
    seed("t26X", 1, "Milestone", ["m1"], ["ada", "gone"]);
    await fillTermFromPreviousTerm("t26F", actor);
    expect(s.rows.find((r) => r.termId === "t26F")!.owners).toEqual(["ada"]);
  });

  it("rejects when there is no earlier term or the term is unknown", async () => {
    await expect(fillTermFromPreviousTerm("t25W", actor)).rejects.toThrow("no earlier term");
    await expect(fillTermFromPreviousTerm("missing", actor)).rejects.toMatchObject({ status: 404 });
  });
});

describe("milestone events", () => {
  it("emits core.milestone.updated with the changed fields", async () => {
    seed("t26F", 2, "Plan", ["a"]);
    await updateMilestone({ id: "t26F-2-Plan-a", notes: "x" }, actor);
    expect(s.audit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({
      type: "core.milestone.updated",
      data: { termId: "t26F", fields: ["notes"] },
    }));
  });

  it("emits core.milestone.moved with both weeks", async () => {
    seed("t26F", 2, "Plan", ["a"]);
    await moveMilestone({ id: "t26F-2-Plan-a", toWeek: 4 }, actor);
    expect(s.audit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({
      type: "core.milestone.moved",
      data: { termId: "t26F", fromWeek: 2, toWeek: 4 },
    }));
  });

  it("emits core.milestone.term_filled once for the whole copy and nothing when nothing copies", async () => {
    seed("t26X", 1, "Milestone", ["m1", "m2"]);
    await fillTermFromPreviousTerm("t26F", actor);
    expect(s.audit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({
      type: "core.milestone.term_filled",
      entityId: "t26F",
      data: { fromTermId: "t26X", copied: 2 },
    }));
    s.audit.mockClear();
    await fillTermFromPreviousTerm("t26F", actor);
    expect(s.audit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    await expect(deleteMilestone("nope", actor)).rejects.toThrow("Milestone not found");
    expect(s.audit).not.toHaveBeenCalled();
  });
});

describe("getTermMilestones", () => {
  it("returns the previous term's items beside the term's own", async () => {
    seed("t26X", 3, "Milestone", ["last"]);
    seed("t26F", 3, "Milestone", ["now"]);
    const out = await getTermMilestones("t26F");
    expect(out.previousTerm).toEqual({ id: "t26X", code: "26X" });
    expect(out.previousTermItems.map((i) => i.title)).toEqual(["last"]);
    expect(out.items.map((i) => i.title)).toEqual(["now"]);
  });
});

describe("updateMilestone showOnProjects", () => {
  it("toggles the flag and reports it on the item", async () => {
    seed("t26F", 2, "Milestone", ["a"]);
    const out = await updateMilestone({ id: "t26F-2-Milestone-a", showOnProjects: true }, actor);
    expect(out).toMatchObject({ deleted: false, item: { showOnProjects: true } });
    expect(s.rows[0]!.showOnProjects).toBe(true);
  });
});

describe("listShowOnProjectsMilestones", () => {
  it("returns only flagged items with their lab week dates", async () => {
    prisma.term.findUnique = vi.fn(async () => ({
      startDate: new Date("2026-09-14T00:00:00Z"),
      endDate: new Date("2026-11-27T00:00:00Z"),
    })) as never;
    seed("t26F", 2, "Milestone", ["shown", "hidden"]);
    s.rows.find((r) => r.title === "shown")!.showOnProjects = true;
    const out = await listShowOnProjectsMilestones("t26F");
    expect(out.map((o) => o.title)).toEqual(["shown"]);
    expect(out[0]!.startsOn).toEqual(new Date("2026-09-21T00:00:00Z"));
    expect(out[0]!.endsOn).toEqual(new Date("2026-09-27T00:00:00Z"));
  });
});

describe("listCoreMembersForTerm", () => {
  it("signs an uploaded photo instead of returning the stored key", async () => {
    prisma.coreAssignment.findMany.mockResolvedValueOnce([
      { userId: "u1", user: { firstName: "Ada", lastName: null, daliEmail: null, photoUrl: "uploads/ada.png" } },
    ] as never);
    await expect(listCoreMembersForTerm("t1")).resolves.toEqual([
      { id: "u1", name: "Ada", photoUrl: "https://signed.example/uploads/ada.png" },
    ]);
  });

  it("returns each Core member's photo, sorted by name", async () => {
    prisma.coreAssignment.findMany.mockResolvedValueOnce([
      { userId: "u2", user: { firstName: "Zoe", lastName: null, daliEmail: null, photoUrl: "https://img/zoe.png" } },
      { userId: "u1", user: { firstName: "Ada", lastName: null, daliEmail: null, photoUrl: null } },
    ] as never);
    await expect(listCoreMembersForTerm("t1")).resolves.toEqual([
      { id: "u1", name: "Ada", photoUrl: null },
      { id: "u2", name: "Zoe", photoUrl: "https://img/zoe.png" },
    ]);
    expect(prisma.coreAssignment.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { termId: "t1" },
        select: expect.objectContaining({ user: { select: expect.objectContaining({ photoUrl: true }) } }),
      }),
    );
  });
});

describe("deadlines and rich notes", () => {
  const doc = [
    { type: "paragraph", content: [{ type: "link", href: "https://dali.dartmouth.edu", content: [{ type: "text", text: "Site", styles: {} }] }] },
    { type: "image", props: { url: "/api/upload/raw?key=doc-images%2Fa.png", caption: "Board" } },
  ];

  beforeEach(() => {
    s.rows = [];
    s.core = [];
    s.terms = [{ id: "t1", code: "26S", year: 2026, season: "S", sortKey: 1 }];
  });

  it("creates an item with a deadline", async () => {
    const item = await createMilestone({ termId: "t1", week: 3, title: "Ship", dueOn: "2026-12-04" }, actor);
    expect(item.dueOn).toBe("2026-12-04");
    expect(s.rows[0].dueOn).toEqual(new Date("2026-12-04T00:00:00Z"));
  });

  it("sets and clears a deadline", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const id = s.rows[0].id;
    const set = await updateMilestone({ id, dueOn: "2026-11-20" }, actor);
    expect(set.deleted === false && set.item.dueOn).toBe("2026-11-20");
    const cleared = await updateMilestone({ id, dueOn: "" }, actor);
    expect(cleared.deleted === false && cleared.item.dueOn).toBeNull();
  });

  it("leaves the deadline alone when it isn't sent", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const id = s.rows[0].id;
    await updateMilestone({ id, dueOn: "2026-11-20" }, actor);
    const res = await updateMilestone({ id, title: "B" }, actor);
    expect(res.deleted === false && res.item.dueOn).toBe("2026-11-20");
  });

  it("rejects an impossible deadline", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    await expect(updateMilestone({ id: s.rows[0].id, dueOn: "2026-02-30" }, actor)).rejects.toThrow(MilestoneError);
  });

  it("stores rich notes with a plain-text copy for text readers", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const res = await updateMilestone({ id: s.rows[0].id, notesDoc: doc }, actor);
    expect(res.deleted === false && res.item.notesDoc).toEqual(doc);
    expect(s.rows[0].notes).toBe("Site");
  });

  it("keeps notes that hold only an image", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const imageOnly = [{ type: "paragraph", content: [] }, { type: "image", props: { url: "/api/upload/raw?key=x" } }];
    const res = await updateMilestone({ id: s.rows[0].id, notesDoc: imageOnly }, actor);
    expect(res.deleted === false && res.item.notesDoc).toEqual(imageOnly);
  });

  it("keeps an image nested under another block", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const nested = [{ type: "paragraph", content: [], children: [{ type: "image", props: { url: "/x.png" } }] }];
    const res = await updateMilestone({ id: s.rows[0].id, notesDoc: nested }, actor);
    expect(res.deleted === false && res.item.notesDoc).toEqual(nested);
  });

  it("clears both copies when rich notes are emptied", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const id = s.rows[0].id;
    await updateMilestone({ id, notesDoc: doc }, actor);
    const res = await updateMilestone({ id, notesDoc: [{ type: "paragraph", content: [] }] }, actor);
    expect(res.deleted === false && res.item).toMatchObject({ notes: null, notesDoc: null });
  });

  it("clears both copies when rich notes are removed", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const id = s.rows[0].id;
    await updateMilestone({ id, notesDoc: doc }, actor);
    const res = await updateMilestone({ id, notesDoc: null }, actor);
    expect(res.deleted === false && res.item).toMatchObject({ notes: null, notesDoc: null });
  });

  it("drops the rich copy when plain-text notes are written", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const id = s.rows[0].id;
    await updateMilestone({ id, notesDoc: doc }, actor);
    const res = await updateMilestone({ id, notes: "From an agent" }, actor);
    expect(res.deleted === false && res.item).toMatchObject({ notes: "From an agent", notesDoc: null });
  });

  it("rejects notes that are too long", async () => {
    seed("t1", 2, "Milestone", ["A"]);
    const huge = [{ type: "paragraph", content: "x".repeat(MAX_NOTES_DOC_BYTES) }];
    await expect(updateMilestone({ id: s.rows[0].id, notesDoc: huge }, actor)).rejects.toThrow("Notes are too long");
  });
});

describe("assigning to groups and projects", () => {
  it("assigns groups, projects and people together", async () => {
    seed("t26F", 2, "Milestone", ["A"]);
    const res = await updateMilestone(
      { id: s.rows[0]!.id, ownerIds: ["ada"], groupIds: ["gDesign"], projectIds: ["pWiki", "pMap"] },
      actor,
    );
    expect(res.deleted === false && res.item).toMatchObject({
      owners: [{ id: "ada" }],
      groups: [{ id: "gDesign", name: "Design" }],
      projects: [
        { id: "pMap", name: "Map" },
        { id: "pWiki", name: "Wiki" },
      ],
    });
  });

  it("creates an item for groups and projects", async () => {
    const item = await createMilestone({ termId: "t26F", week: 1, title: "A", groupIds: ["gDesign"], projectIds: ["pMap"] }, actor);
    expect(item.groups.map((g) => g.id)).toEqual(["gDesign"]);
    expect(item.projects.map((p) => p.id)).toEqual(["pMap"]);
  });

  it("rejects a group that doesn't exist", async () => {
    seed("t26F", 2, "Milestone", ["A"]);
    await expect(updateMilestone({ id: s.rows[0]!.id, groupIds: ["nope"] }, actor)).rejects.toThrow("Group not found");
  });

  it("rejects a project that isn't running this term", async () => {
    seed("t26F", 2, "Milestone", ["A"]);
    await expect(updateMilestone({ id: s.rows[0]!.id, projectIds: ["pOld"] }, actor)).rejects.toThrow(
      "Projects must run this term",
    );
  });

  it("drops single projects when set to all projects", async () => {
    seed("t26F", 2, "Milestone", ["A"]);
    const id = s.rows[0]!.id;
    await updateMilestone({ id, projectIds: ["pWiki"] }, actor);
    const res = await updateMilestone({ id, showOnProjects: true, projectIds: ["pWiki"] }, actor);
    expect(res.deleted === false && res.item).toMatchObject({ showOnProjects: true, projects: [] });
  });

  it("creating for all projects ignores single projects", async () => {
    const item = await createMilestone({ termId: "t26F", week: 1, title: "A", showOnProjects: true, projectIds: ["pMap"] }, actor);
    expect(item.showOnProjects).toBe(true);
    expect(item.projects).toEqual([]);
  });

  it("clears groups and projects back to the whole lab", async () => {
    seed("t26F", 2, "Milestone", ["A"]);
    const id = s.rows[0]!.id;
    await updateMilestone({ id, groupIds: ["gDesign"], projectIds: ["pWiki"] }, actor);
    const res = await updateMilestone({ id, ownerIds: [], groupIds: [], projectIds: [], showOnProjects: false }, actor);
    expect(res.deleted === false && res.item).toMatchObject({ owners: [], groups: [], projects: [], showOnProjects: false });
  });

  it("leaves groups and projects alone when not sent", async () => {
    seed("t26F", 2, "Milestone", ["A"]);
    const id = s.rows[0]!.id;
    await updateMilestone({ id, groupIds: ["gDesign"], projectIds: ["pWiki"] }, actor);
    const res = await updateMilestone({ id, title: "B" }, actor);
    expect(res.deleted === false && res.item.groups.map((g) => g.id)).toEqual(["gDesign"]);
    expect(res.deleted === false && res.item.projects.map((p) => p.id)).toEqual(["pWiki"]);
  });

  it("offers active groups and this term's projects, without per-project groups", async () => {
    const options = await listAudienceOptions("t26F");
    expect(options.groups).toEqual([{ id: "gDesign", name: "Design" }]);
    expect(options.projects.map((p) => p.id)).toEqual(["pWiki", "pMap"]);
  });

  it("copies groups, and projects still running, from the previous term", async () => {
    seed("t26X", 1, "Milestone", ["m1"]);
    s.rows[0]!.groups = ["gDesign"];
    s.rows[0]!.projects = ["pWiki", "pOld"];
    await fillTermFromPreviousTerm("t26F", actor);
    const copied = s.rows.find((r) => r.termId === "t26F" && r.title === "m1")!;
    expect(copied.groups).toEqual(["gDesign"]);
    expect(copied.projects).toEqual(["pWiki"]);
  });
});

describe("a project's timeline milestones", () => {
  beforeEach(() => {
    prisma.term.findUnique = vi.fn(async () => ({
      startDate: new Date("2026-09-14T00:00:00Z"),
      endDate: new Date("2026-11-27T00:00:00Z"),
    })) as never;
  });

  it("shows all-projects items and items for that project only", async () => {
    seed("t26F", 2, "Milestone", ["everyone", "wiki only", "map only", "lab only"]);
    const row = (t: string) => s.rows.find((r) => r.title === t)!;
    row("everyone").showOnProjects = true;
    row("wiki only").projects = ["pWiki"];
    row("map only").projects = ["pMap"];
    expect((await listShowOnProjectsMilestones("t26F", "pWiki")).map((m) => m.title)).toEqual(["everyone", "wiki only"]);
    expect((await listShowOnProjectsMilestones("t26F", "pMap")).map((m) => m.title)).toEqual(["everyone", "map only"]);
  });

  it("shows only all-projects items without a project", async () => {
    seed("t26F", 2, "Milestone", ["everyone", "wiki only"]);
    s.rows.find((r) => r.title === "everyone")!.showOnProjects = true;
    s.rows.find((r) => r.title === "wiki only")!.projects = ["pWiki"];
    expect((await listShowOnProjectsMilestones("t26F")).map((m) => m.title)).toEqual(["everyone"]);
  });
});

describe("checklists", () => {
  beforeEach(() => {
    seed("t26F", 2, "Milestone", ["Bug hunt"]);
  });
  const mid = () => s.rows[0]!.id;

  it("adds items in order, trimmed, and logs the change", async () => {
    await addChecklistItem({ id: mid(), title: "  File three issues " }, actor);
    await addChecklistItem({ id: mid(), title: "Triage them" }, actor);
    expect(s.items.map((i) => [i.title, i.position])).toEqual([
      ["File three issues", 0],
      ["Triage them", 1],
    ]);
    expect(s.audit).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "core.milestone.updated", entityId: mid(), data: { termId: "t26F", fields: ["checklist"] } }),
    );
  });

  it("shows the checklist on the Core page", async () => {
    await addChecklistItem({ id: mid(), title: "File issues" }, actor);
    const { items } = await getTermMilestones("t26F");
    expect(items[0]!.checklist).toMatchObject([{ id: s.items[0]!.id, title: "File issues" }]);
  });

  it("refuses a blank or too long item", async () => {
    await expect(addChecklistItem({ id: mid(), title: "   " }, actor)).rejects.toThrow("Checklist items need a name");
    await expect(addChecklistItem({ id: mid(), title: "x".repeat(201) }, actor)).rejects.toThrow("too long");
    expect(s.items).toEqual([]);
  });

  it("caps a checklist at 30 items", async () => {
    for (let i = 0; i < 30; i++) s.items.push({ id: `x${i}`, milestoneId: mid(), title: `t${i}`, position: i });
    await expect(addChecklistItem({ id: mid(), title: "One more" }, actor)).rejects.toThrow("up to 30");
  });

  it("refuses a milestone or item that doesn't exist", async () => {
    await expect(addChecklistItem({ id: "nope", title: "A" }, actor)).rejects.toMatchObject({ status: 404 });
    await expect(renameChecklistItem({ itemId: "nope", title: "A" }, actor)).rejects.toMatchObject({ status: 404 });
    await expect(removeChecklistItem("nope", actor)).rejects.toMatchObject({ status: 404 });
    await expect(clearChecklist("nope", actor)).rejects.toMatchObject({ status: 404 });
  });

  it("renames, removes and clears items", async () => {
    await addChecklistItem({ id: mid(), title: "A" }, actor);
    await addChecklistItem({ id: mid(), title: "B" }, actor);
    const [a, b] = s.items;
    await renameChecklistItem({ itemId: a!.id, title: " A2 " }, actor);
    expect(s.items[0]!.title).toBe("A2");
    await removeChecklistItem(b!.id, actor);
    expect(s.items.map((i) => i.title)).toEqual(["A2"]);
    await clearChecklist(mid(), actor);
    expect(s.items).toEqual([]);
  });

  describe("project teams ticking items", () => {
    beforeEach(async () => {
      await addChecklistItem({ id: mid(), title: "File issues" }, actor);
      await addChecklistItem({ id: mid(), title: "Fix one" }, actor);
    });

    it("ticks and unticks an item for one project only", async () => {
      s.rows[0]!.showOnProjects = true;
      const [a] = s.items;
      await setChecklistCheck({ itemId: a!.id, projectId: "pWiki", done: true });
      await setChecklistCheck({ itemId: a!.id, projectId: "pWiki", done: true });
      expect(s.checks).toEqual([{ itemId: a!.id, projectId: "pWiki" }]);
      await setChecklistCheck({ itemId: a!.id, projectId: "pWiki", done: false });
      expect(s.checks).toEqual([]);
    });

    it("lets a project tick a milestone tied to it", async () => {
      s.rows[0]!.projects = ["pMap"];
      await setChecklistCheck({ itemId: s.items[0]!.id, projectId: "pMap", done: true });
      expect(s.checks).toHaveLength(1);
    });

    it("refuses a project the milestone isn't shown on", async () => {
      s.rows[0]!.projects = ["pMap"];
      await expect(setChecklistCheck({ itemId: s.items[0]!.id, projectId: "pWiki", done: true })).rejects.toMatchObject({
        status: 404,
      });
      await expect(setChecklistCheck({ itemId: "nope", projectId: "pWiki", done: true })).rejects.toMatchObject({ status: 404 });
      expect(s.checks).toEqual([]);
    });

    it("shows Core which projects ticked each item", async () => {
      s.rows[0]!.showOnProjects = true;
      const [a, b] = s.items;
      await setChecklistCheck({ itemId: a!.id, projectId: "pWiki", done: true });
      await setChecklistCheck({ itemId: a!.id, projectId: "pMap", done: true });
      await setChecklistCheck({ itemId: b!.id, projectId: "pMap", done: true });
      const { items } = await getTermMilestones("t26F");
      expect(items[0]!.checklist.map((c) => [c.title, [...c.checkedBy].sort()])).toEqual([
        ["File issues", ["pMap", "pWiki"]],
        ["Fix one", ["pMap"]],
      ]);
    });

    it("gives each project timeline its own ticks", async () => {
      prisma.term.findUnique = vi.fn(async () => ({
        startDate: new Date("2026-09-14T00:00:00Z"),
        endDate: new Date("2026-11-27T00:00:00Z"),
      })) as never;
      s.rows[0]!.showOnProjects = true;
      const [a, b] = s.items;
      await setChecklistCheck({ itemId: a!.id, projectId: "pWiki", done: true });
      const wiki = await listShowOnProjectsMilestones("t26F", "pWiki");
      expect(wiki[0]!.checklist).toEqual([
        { id: a!.id, title: "File issues", done: true },
        { id: b!.id, title: "Fix one", done: false },
      ]);
      const map = await listShowOnProjectsMilestones("t26F", "pMap");
      expect(map[0]!.checklist.every((c) => !c.done)).toBe(true);
    });
  });
});

describe("ticking a checklist on the Core page", () => {
  beforeEach(async () => {
    seed("t26F", 4, "Milestone", ["Hiring panel"], ["ada"]);
    await addChecklistItem({ id: s.rows[0]!.id, title: "Book rooms" }, actor);
  });

  it("ticks and unticks an item for a milestone that isn't for projects", async () => {
    const itemId = s.items[0]!.id;
    await setChecklistDone({ itemId, done: true }, actor);
    expect(s.items[0]!.doneAt).toBeInstanceOf(Date);
    let { items } = await getTermMilestones("t26F");
    expect(items[0]!.checklist).toEqual([{ id: itemId, title: "Book rooms", done: true, checkedBy: [] }]);
    await setChecklistDone({ itemId, done: false }, actor);
    expect(s.items[0]!.doneAt).toBeNull();
    ({ items } = await getTermMilestones("t26F"));
    expect(items[0]!.checklist[0]!.done).toBe(false);
    expect(s.audit).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "core.milestone.updated", data: { termId: "t26F", fields: ["checklist"] } }),
    );
  });

  it("leaves project milestones to the project teams", async () => {
    s.rows[0]!.showOnProjects = true;
    await expect(setChecklistDone({ itemId: s.items[0]!.id, done: true }, actor)).rejects.toThrow(
      "Project teams tick this checklist on their timelines",
    );
    s.rows[0]!.showOnProjects = false;
    s.rows[0]!.projects = ["pMap"];
    await expect(setChecklistDone({ itemId: s.items[0]!.id, done: true }, actor)).rejects.toThrow("Project teams");
    expect(s.items[0]!.doneAt ?? null).toBeNull();
  });

  it("refuses an item that doesn't exist", async () => {
    await expect(setChecklistDone({ itemId: "nope", done: true }, actor)).rejects.toMatchObject({ status: 404 });
  });
});

describe("addMilestoneToTaskboard", () => {
  beforeEach(() => {
    s.createTask.mockReset();
    s.createTask.mockResolvedValue({ id: "task1" });
  });

  it("copies the title, notes, deadline and Core assignees onto the Core taskboard", async () => {
    seed("t26F", 3, "Plan", ["Book the venue"], ["ada", "bo"]);
    const row = s.rows[0]!;
    row.notes = "  Ask facilities first. ";
    row.dueOn = new Date("2026-12-04T00:00:00Z");
    await expect(addMilestoneToTaskboard(row.id, { userId: "ada" })).resolves.toEqual({ taskId: "task1" });
    expect(s.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "coreBoard",
        actorId: "ada",
        title: "Book the venue",
        description: "Ask facilities first.",
        dueAt: new Date("2026-12-04T00:00:00Z"),
        assigneeUserIds: ["ada", "bo"],
        offTeam: "skip",
      }),
    );
  });

  it("leaves the deadline and description empty when the item has none", async () => {
    seed("t26F", 3, "Milestone", ["Demo"], ["ada"]);
    s.rows[0]!.notes = null;
    await addMilestoneToTaskboard(s.rows[0]!.id, actor);
    expect(s.createTask).toHaveBeenCalledWith(expect.objectContaining({ description: null, dueAt: null }));
  });

  it("refuses an item with no Core assignees or one that doesn't exist", async () => {
    seed("t26F", 3, "Milestone", ["Lab-wide"]);
    await expect(addMilestoneToTaskboard(s.rows[0]!.id, actor)).rejects.toThrow("Assign it to Core members first");
    await expect(addMilestoneToTaskboard("nope", actor)).rejects.toMatchObject({ status: 404 });
    expect(s.createTask).not.toHaveBeenCalled();
  });

  it("passes the taskboard's own errors on", async () => {
    seed("t26F", 3, "Plan", ["X"], ["ada"]);
    const { TaskCreateError } = await import("~/projects/lib/task-create.server");
    s.createTask.mockRejectedValue(new TaskCreateError("Title is required", 400));
    await expect(addMilestoneToTaskboard(s.rows[0]!.id, actor)).rejects.toMatchObject({
      name: "MilestoneError",
      message: "Title is required",
      status: 400,
    });
  });
});

describe("listCoreMeetingNotes", () => {
  const span = { startMs: Date.UTC(2026, 10, 9), endMs: Date.UTC(2027, 0, 20) };

  it("asks only for live notes from Core meetings in the term's weeks", async () => {
    s.pages = [];
    await listCoreMeetingNotes(span);
    expect(prisma.page.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          archivedAt: null,
          meetingNote: { isCoreMeeting: true, status: { not: "Cancelled" } },
        }),
      }),
    );
  });

  it("puts an evening meeting in the week of the day it was held, up to the last evening", async () => {
    const at = (id: string, iso: string) => ({ id, title: id, meetingOccurrenceStart: new Date(iso), meetingNote: { title: id } });
    s.pages = [
      at("sunday evening", "2026-11-23T00:30:00Z"),
      at("monday", "2026-11-23T19:00:00Z"),
    ];
    const [sunday, monday] = await listCoreMeetingNotes(span);
    expect(monday!.week).toBe(sunday!.week + 1);
    const { where } = prisma.page.findMany.mock.lastCall![0] as unknown as { where: { meetingOccurrenceStart: { lt: Date } } };
    const last = where.meetingOccurrenceStart.lt.getTime() - 2 * 86_400_000;
    s.pages = [
      at("last evening", new Date(last + 25.5 * 3_600_000).toISOString()),
      at("the day after", new Date(last + 43 * 3_600_000).toISOString()),
    ];
    expect((await listCoreMeetingNotes(span)).map((n) => [n.id, n.week])).toEqual([["last evening", 10]]);
  });

  it("tags each note with its lab week and drops ones outside the weeks", async () => {
    s.pages = [
      { id: "n1", title: "Note", meetingOccurrenceStart: new Date("2026-11-17T19:00:00Z"), meetingNote: { title: "Core sync" } },
      { id: "n2", title: "Stray", meetingOccurrenceStart: new Date("2027-03-01T19:00:00Z"), meetingNote: null },
    ];
    const out = await listCoreMeetingNotes(span);
    expect(out).toEqual([
      { id: "n1", title: "Note", meetingTitle: "Core sync", occurredMs: Date.parse("2026-11-17T19:00:00Z"), week: 2 },
    ]);
  });
});
