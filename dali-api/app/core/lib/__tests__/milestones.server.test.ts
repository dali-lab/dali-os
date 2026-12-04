import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = {
  id: string;
  termId: string;
  week: number;
  kind: "Milestone" | "Plan";
  title: string;
  notes: string | null;
  position: number;
  showOnProjects?: boolean;
  createdAt: number;
  owners: string[];
};

const s = vi.hoisted(() => ({
  rows: [] as Row[],
  terms: [] as { id: string; code: string; year: number; season: string; sortKey: number }[],
  core: [] as { userId: string; termId: string }[],
  seq: 0,
  audit: vi.fn(),
}));

function matches(r: Row, where: Record<string, unknown> = {}) {
  return Object.entries(where).every(([k, v]) => (r as never)[k] === v);
}

function present(r: Row) {
  return {
    ...r,
    owners: r.owners.map((id) => ({ userId: id, user: { id, firstName: id, lastName: null, daliEmail: null } })),
  };
}

const coreMilestone = {
  findMany: vi.fn(async ({ where, orderBy }: { where?: Record<string, unknown>; orderBy?: unknown; distinct?: string[] } = {}) => {
    let out = s.rows.filter((r) => matches(r, where));
    out = [...out].sort((a, b) => a.week - b.week || a.position - b.position || a.createdAt - b.createdAt);
    void orderBy;
    return out.map(present);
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
      position: data.position,
      showOnProjects: data.showOnProjects ?? false,
      createdAt: s.seq,
      owners: (data.owners?.create ?? []).map((o: { userId: string }) => o.userId),
    };
    s.rows.push(row);
    return present(row);
  }),
  update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, any> }) => {
    const r = s.rows.find((x) => x.id === where.id)!;
    for (const k of ["title", "notes", "position", "week", "kind", "showOnProjects"]) if (k in data) (r as any)[k] = data[k];
    if (data.owners?.create) r.owners = data.owners.create.map((o: { userId: string }) => o.userId);
    return present(r);
  }),
  delete: vi.fn(async ({ where }: { where: { id: string } }) => {
    s.rows = s.rows.filter((r) => r.id !== where.id);
  }),
};

const prisma = {
  coreMilestone,
  coreMilestoneOwner: {
    deleteMany: vi.fn(async ({ where }: { where: { milestoneId: string } }) => {
      const r = s.rows.find((x) => x.id === where.milestoneId);
      if (r) r.owners = [];
    }),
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

vi.mock("~/lib/db.server", () => ({ get prisma() { return prisma; } }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: s.audit,
}));
vi.mock("~/lib/core-members.server", () => ({
  personName: (u: { firstName: string | null }) => u.firstName ?? "Unknown",
}));

import {
  MilestoneError,
  createMilestone,
  deleteMilestone,
  fillTermFromPreviousTerm,
  getTermMilestones,
  listShowOnProjectsMilestones,
  moveMilestone,
  updateMilestone,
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

beforeEach(() => {
  s.rows = [];
  s.seq = 0;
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
