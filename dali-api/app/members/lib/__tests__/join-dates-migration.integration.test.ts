import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";

const statements = readFileSync(
  join(process.cwd(), "prisma/migrations/20261228180000_real_join_and_assignment_dates/migration.sql"),
  "utf8",
).split(/;\s*$/m).filter((s) => s.includes("UPDATE"));
const run = async () => {
  let changed = 0;
  for (const s of statements) changed += await prisma.$executeRawUnsafe(s);
  return changed;
};

const IMPORTED = new Date("2026-10-15T14:00:00Z");
const START = { "18F": new Date("2018-09-10"), "26S": new Date("2026-03-30"), "26X": new Date("2026-06-25") };
type Code = keyof typeof START;

let termIds: Record<Code, string>;
let projectId: string;
let domainId: string;

beforeEach(async () => {
  const term = async (code: Code, year: number, season: "F" | "S" | "X", sortKey: number, endDate: string) =>
    (await prisma.term.create({ data: { code, year, season, sortKey, startDate: START[code], endDate: new Date(endDate) } })).id;
  termIds = {
    "18F": await term("18F", 2018, "F", 20184, "2018-11-25"),
    "26S": await term("26S", 2026, "S", 20262, "2026-06-09"),
    "26X": await term("26X", 2026, "X", 20263, "2026-09-01"),
  };
  projectId = (await prisma.project.create({ data: { name: "Evergreen" } })).id;
  domainId = (await prisma.domain.create({ data: { name: "Data", code: "Data", displayName: "Data" } })).id;
});

const member = async (createdAt = IMPORTED, onboardedAt: Date | null = null) =>
  (await prisma.user.create({ data: { firstName: "Ada", lastName: "Lovelace", daliMember: { create: { createdAt, onboardedAt } } } })).id;
const assign = async (userId: string, code: Code, createdAt: Date) =>
  (await prisma.projectAssignment.create({ data: { userId, projectId, domainId, termId: termIds[code], level: "P1", createdAt } })).id;
const assignedAt = async (id: string) => (await prisma.projectAssignment.findUniqueOrThrow({ where: { id } })).createdAt;
const membership = (userId: string) => prisma.dALIMember.findUniqueOrThrow({ where: { userId } });

describe("real join and assignment dates", () => {
  it("moves a membership to the first term on a project, once, and leaves onboarding alone", async () => {
    const id = await member(IMPORTED, IMPORTED);
    await assign(id, "26S", IMPORTED);
    await assign(id, "18F", IMPORTED);

    expect(await run()).toBe(3);
    expect(await run()).toBe(0);

    expect(await membership(id)).toMatchObject({ createdAt: START["18F"], onboardedAt: IMPORTED });
  });

  it("counts Core terms too", async () => {
    const id = await member();
    await assign(id, "26S", IMPORTED);
    await prisma.coreAssignment.create({ data: { userId: id, termId: termIds["18F"], backfilled: true } });
    await run();
    expect((await membership(id)).createdAt).toEqual(START["18F"]);
  });

  it("keeps a membership that is older than its first assignment, or has none", async () => {
    const early = new Date("2026-05-20T12:00:00Z");
    const hired = await member(early);
    await assign(hired, "26X", early);
    const unassigned = await member();
    await run();
    expect((await membership(hired)).createdAt).toEqual(early);
    expect((await membership(unassigned)).createdAt).toEqual(IMPORTED);
  });

  it("dates imported assignments to the term's first day and keeps real mid-term joins", async () => {
    const id = await member();
    const other = await member();
    const midSpring = await assign(id, "26S", new Date("2026-06-04T12:00:00Z"));
    const afterSummer = await assign(id, "26X", IMPORTED);
    const joinedMidSummer = new Date("2026-07-10T12:00:00Z");
    const midSummer = await assign(other, "26X", joinedMidSummer);
    await run();
    expect(await assignedAt(midSpring)).toEqual(START["26S"]);
    expect(await assignedAt(afterSummer)).toEqual(START["26X"]);
    expect(await assignedAt(midSummer)).toEqual(joinedMidSummer);
  });
});
