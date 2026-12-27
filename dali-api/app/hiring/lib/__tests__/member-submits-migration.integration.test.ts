import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";

const migration = readFileSync(
  join(process.cwd(), "prisma/migrations/20261226190000_stamp_member_domain_application_submits/migration.sql"),
  "utf8",
);
const run = () => prisma.$executeRawUnsafe(migration);

const FIRST = new Date("2026-10-01T12:00:00Z");
const LATER = new Date("2026-10-05T12:00:00Z");

async function setup(applicants: "Students" | "Interns" | "LabMembers", statuses: ["Draft" | "Submitted" | "Withdrawn", Date][]) {
  const user = await prisma.user.create({ data: { firstName: "A", lastName: "B", dartmouthEmail: `${applicants}@example.edu` } });
  const cycle = await prisma.applicationCycle.create({ data: { name: applicants, applicants } });
  const application = await prisma.application.create({
    data: {
      userId: user.id,
      applicationCycleId: cycle.id,
      answers: {},
      statusUpdates: { create: statuses.map(([newStatus, createdAt]) => ({ newStatus, createdAt, userId: user.id })) },
    },
  });
  const add = async (code: string, over: object = {}) => {
    const name = `${applicants}-${code}`;
    const domain = await prisma.domain.create({ data: { name, code: name, displayName: name } });
    return (
      await prisma.domainApplication.create({ data: { applicationId: application.id, domainId: domain.id, answers: {}, ...over } })
    ).id;
  };
  return add;
}

const sentAt = async (id: string) => (await prisma.domainApplication.findUniqueOrThrow({ where: { id } })).submittedAt;

describe("stamping member submits", () => {
  it.each(["Interns", "LabMembers"] as const)("dates a submitted %s domain from its first submit, once", async (applicants) => {
    const add = await setup(applicants, [["Draft", new Date("2026-09-30")], ["Submitted", FIRST], ["Submitted", LATER]]);
    const picked = await add("picked");
    const dropped = await add("dropped", { selected: false });
    const stamped = await add("stamped", { submittedAt: LATER });

    expect(await run()).toBe(1);
    expect(await run()).toBe(0);

    expect(await sentAt(picked)).toEqual(FIRST);
    expect(await sentAt(dropped)).toBeNull();
    expect(await sentAt(stamped)).toEqual(LATER);
  });

  it("leaves an unsent domain of a submitted Students application, and a member draft, alone", async () => {
    const student = await (await setup("Students", [["Submitted", FIRST]]))("unsent");
    const draft = await (await setup("Interns", [["Draft", FIRST]]))("draft");

    expect(await run()).toBe(0);

    expect(await sentAt(student)).toBeNull();
    expect(await sentAt(draft)).toBeNull();
  });
});
