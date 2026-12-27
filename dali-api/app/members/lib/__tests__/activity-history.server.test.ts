import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({ projectAssignment: { findMany: vi.fn() }, term: { findMany: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma }));

import { loadActivityHistory } from "../activity-history.server";

const F26 = { code: "26F", sortKey: 20264, startDate: new Date("2026-09-14"), endDate: new Date("2026-11-25") };
const base = { targetId: "u1", onboardedAt: null, education: null };
const attendance = { present: 2, excused: 0, held: 3, total: 3 };

beforeEach(() => {
  prisma.term.findMany.mockResolvedValue([F26]);
  prisma.projectAssignment.findMany.mockResolvedValue([]);
});

const events = async (args: Partial<Parameters<typeof loadActivityHistory>[0]>) =>
  (await loadActivityHistory({ ...base, ...args })).flatMap((g) => g.events.map((e) => ({ ...e, term: g.termCode })));

describe("loadActivityHistory", () => {
  it("links a project, and dates it by the term's first day unless they joined later", async () => {
    const row = (id: string, createdAt: string) => ({
      id,
      level: "P2",
      createdAt: new Date(createdAt),
      project: { id: `p-${id}`, name: id },
      domain: { name: "Engineering" },
      term: F26,
    });
    prisma.projectAssignment.findMany.mockResolvedValue([row("early", "2026-08-20"), row("late", "2026-10-02T15:00:00Z")]);
    const [late, early] = await events({});
    expect(early).toMatchObject({ href: "/projects/p-early", date: F26.startDate.toISOString(), isDay: true, level: "P2", assignmentId: "early" });
    expect(late).toMatchObject({ date: "2026-10-02T15:00:00.000Z", isDay: false, meta: "Project · Engineering" });
  });

  it("links a signed agreement only for the person who signed it", async () => {
    const agreements = [{ signatureId: "s1", bindingId: "b1", documentName: "Term agreement", context: "26F", signedAt: "2026-09-20T00:00:00.000Z" }];
    expect((await events({ agreements }))[0]).not.toHaveProperty("href");
    expect((await events({ agreements, linkAgreements: true }))[0]).toMatchObject({ verb: "Signed", href: "/sign/b1" });
  });

  it("says how a course went, what is only applied for, and the credits earned", async () => {
    const course = (offeringId: string, status: string, certificateIssuedAt: Date | null) => ({
      offeringId,
      title: offeringId,
      type: "Miniseries" as const,
      startsAt: new Date("2026-10-01T00:00:00Z"),
      status,
      attendance,
      certificateIssuedAt,
    });
    const list = await events({
      education: {
        attended: [course("rust", "Approved", new Date()), course("go", "Pending", null)],
        taught: [{ offeringId: "ts", title: "TypeScript", type: "Workshop", termCode: "26F" }],
        ceCredits: [{ termCode: "26F", count: 1 }],
      },
    });
    const line = (key: string) => {
      const e = list.find((x) => x.key === key)!;
      return `${e.verb} ${e.title}: ${e.meta}`;
    };
    expect(line("took-rust")).toBe("Took rust: Miniseries · 2/3 sessions · Certificate");
    expect(line("took-go")).toBe("Applied to go: Miniseries · Pending");
    expect(line("taught-ts")).toBe("Taught TypeScript: Workshop");
    expect(line("ce-26F")).toBe("Earned 1 CE credit: Continuing education");
  });

  it("starts with joining DALI", async () => {
    expect((await events({ onboardedAt: new Date("2026-09-15T12:00:00Z") }))[0]).toMatchObject({ verb: "Joined", title: "DALI", term: "26F" });
  });
});
