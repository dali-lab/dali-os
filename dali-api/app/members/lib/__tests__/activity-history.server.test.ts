import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  projectAssignment: { findMany: vi.fn() },
  coreAssignment: { findMany: vi.fn() },
  domainLeadAssignment: { findMany: vi.fn() },
  technigalaAssignment: { findMany: vi.fn() },
  term: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));

import { loadActivityHistory } from "../activity-history.server";

const S26 = { code: "26S", sortKey: 20262, startDate: new Date("2026-03-30"), endDate: new Date("2026-06-05") };
const base = { targetId: "u1", joined: null, education: null, now: new Date("2026-05-01T00:00:00Z") };

beforeEach(() => {
  db.projectAssignment.findMany.mockResolvedValue([]);
  db.coreAssignment.findMany.mockResolvedValue([]);
  db.domainLeadAssignment.findMany.mockResolvedValue([]);
  db.technigalaAssignment.findMany.mockResolvedValue([]);
  db.term.findMany.mockResolvedValue([S26]);
});

const events = async (args: Partial<Parameters<typeof loadActivityHistory>[0]>) =>
  (await loadActivityHistory({ ...base, ...args })).flatMap((g) => g.events.map((e) => ({ ...e, term: g.termCode })));

describe("courses in a member's history", () => {
  type Course = NonNullable<Parameters<typeof loadActivityHistory>[0]["education"]>["attended"][number];
  const course = (over: Partial<Course> = {}): Course => ({
    offeringId: "figma",
    title: "Figma basics",
    type: "Miniseries",
    startsAt: new Date("2026-04-08T00:00:00Z"),
    status: "Approved",
    attendance: { present: 2, excused: 0, held: 3, total: 3 },
    certificateIssuedAt: null,
    ...over,
  });
  const line = async (over: Partial<Course>) => {
    const [e] = await events({ education: { attended: [course(over)], taught: [], ceCredits: [] } });
    return `${e.verb} ${e.title}: ${e.meta} (${e.term})`;
  };

  it("says they took a course that was approved and has started, with attendance and certificate", async () => {
    expect(await line({ certificateIssuedAt: new Date() })).toBe("Took Figma basics: Miniseries · 2/3 sessions · Certificate (26S)");
    expect(await line({ attendance: { present: 0, excused: 0, held: 0, total: 0 } })).toBe("Took Figma basics: Miniseries (26S)");
  });

  it.each(["Submitted", "Rejected", "Waitlisted", "Withdrawn"])("says they only applied when the application is %s", async (status) => {
    expect(await line({ status, certificateIssuedAt: new Date() })).toBe(`Applied to Figma basics: Miniseries · ${status} (26S)`);
  });

  it("doesn't say they took an approved course before it starts", async () => {
    expect(await line({ startsAt: new Date("2026-05-20T00:00:00Z") })).toBe("Applied to Figma basics: Miniseries · Approved (26S)");
  });

  it("keeps a course with no date, under Other", async () => {
    expect(await line({ startsAt: null })).toBe("Applied to Figma basics: Miniseries · Approved (Other)");
  });

  it("lists credits earned and links courses taken and taught", async () => {
    const list = await events({
      education: {
        attended: [course()],
        taught: [{ offeringId: "ts", title: "TypeScript", type: "Workshop", termCode: "26S" }],
        ceCredits: [{ termCode: "26S", count: 1 }, { termCode: "26W", count: 2 }],
      },
    });
    const find = (key: string) => list.find((e) => e.key === key);
    expect(find("took-figma")?.href).toBe("/education/figma");
    expect(find("taught-ts")?.href).toBe("/education/ts");
    expect(find("ce-26S")).toMatchObject({ verb: "Earned", title: "1 CE credit", term: "26S" });
    expect(find("ce-26W")).toMatchObject({ title: "2 CE credits", term: "26W" });
  });

  it("shows no courses when the viewer may not see education", async () => {
    expect(await events({ education: null })).toEqual([]);
  });
});

describe("projects in a member's history", () => {
  it("links the project, dated by the term's first day unless they joined during it", async () => {
    const row = (id: string, createdAt: string) => ({
      id, level: "P2", createdAt: new Date(createdAt), project: { id: `p-${id}`, name: id }, domain: { name: "Engineering" }, term: S26,
    });
    db.projectAssignment.findMany.mockResolvedValue([
      row("early", "2026-03-01"), row("late", "2026-04-20T15:00:00Z"), row("imported", "2026-10-15T15:00:00Z"),
    ]);
    const [late, early, imported] = await events({});
    expect(imported).toMatchObject({ href: "/projects/p-imported", date: "2026-03-30" });
    expect(early).toMatchObject({ href: "/projects/p-early", date: "2026-03-30" });
    expect(late).toMatchObject({ href: "/projects/p-late", date: "2026-04-20T15:00:00.000Z" });
  });
});

describe("lab roles in a member's history", () => {
  const term = { code: "26S" };
  const lines = async () => (await events({})).map((e) => `${e.verb} ${e.title}: ${e.meta} (${e.term})`);

  it("lists Core terms for someone with no projects, with their title when they had one", async () => {
    db.coreAssignment.findMany.mockResolvedValue([
      { id: "c1", leadTitle: "Design Lead", term },
      { id: "c2", leadTitle: null, term: { code: "26W" } },
    ]);
    db.term.findMany.mockResolvedValue([S26, { ...S26, code: "26W", sortKey: 20261 }]);
    expect(await lines()).toEqual(["Served on Core: Design Lead (26S)", "Served on Core: Lab role (26W)"]);
  });

  it("lists domain lead and Technigala terms", async () => {
    db.domainLeadAssignment.findMany.mockResolvedValue([{ domain: { displayName: "Fullstack Dev" }, term }]);
    db.technigalaAssignment.findMany.mockResolvedValue([{ id: "t1", term }]);
    expect(await lines()).toEqual(["Led Fullstack Dev: Domain lead (26S)", "Supported Technigala: Lab role (26S)"]);
  });

  it("doesn't repeat Core when the title is just Core", async () => {
    db.coreAssignment.findMany.mockResolvedValue([{ id: "c1", leadTitle: "Core", term }]);
    expect(await lines()).toEqual(["Served on Core: Lab role (26S)"]);
  });

  it("puts several domains led in one term on one line", async () => {
    db.domainLeadAssignment.findMany.mockResolvedValue(
      ["Animation", "Writing"].map((displayName) => ({ domain: { displayName }, term })),
    );
    expect(await lines()).toEqual(["Led 2 domains: Domain lead · Animation, Writing (26S)"]);
  });

  it("asks only for this member's roles in terms that have started, imported ones included", async () => {
    await events({});
    for (const model of [db.coreAssignment, db.domainLeadAssignment, db.technigalaAssignment]) {
      expect(model.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: { userId: "u1", term: { startDate: { lte: base.now } } } }),
      );
    }
  });
});

describe("joining the lab in a member's history", () => {
  it("shows only the term when that is all we know", async () => {
    const [e] = await events({ joined: { at: S26.startDate, termOnly: true } });
    expect(e).toMatchObject({ verb: "Joined", title: "DALI", term: "26S", date: null });
  });

  it("shows the day for someone who onboarded on DALI OS", async () => {
    const [e] = await events({ joined: { at: new Date("2026-04-27T12:00:00Z"), termOnly: false } });
    expect(e).toMatchObject({ title: "DALI", term: "26S", date: "2026-04-27T12:00:00.000Z" });
  });

  it("leaves the line out when the join date is unknown", async () => {
    expect(await events({ joined: null })).toEqual([]);
  });
});
