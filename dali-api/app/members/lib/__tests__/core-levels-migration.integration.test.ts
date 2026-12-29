import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { isLeveledDomain } from "~/admin/lib/eligibility.server";
import { prisma } from "~/lib/db.server";

const sql = readFileSync(
  join(process.cwd(), "prisma/migrations/20261229120000_remove_core_domain_levels/migration.sql"),
  "utf8",
);

it("removes levels on the Core domain and keeps real levels and Core terms", async () => {
  const domain = (code: string, isSystem: boolean) =>
    prisma.domain.create({ data: { name: code, code, displayName: code, isSystem } });
  const core = await domain("CORE", true);
  const data = await domain("Data", false);
  const term = await prisma.term.create({
    data: { code: "26S", year: 2026, season: "S", sortKey: 20262, startDate: new Date("2026-03-30"), endDate: new Date("2026-06-09") },
  });
  const user = await prisma.user.create({
    data: {
      firstName: "Ada",
      lastName: "Lovelace",
      domainEligibilities: { create: [{ domainId: core.id, level: "P3" }, { domainId: data.id, level: "P2" }] },
      coreAssignments: { create: { termId: term.id } },
    },
  });

  expect(await prisma.$executeRawUnsafe(sql)).toBe(1);

  const left = await prisma.domainEligibility.findMany({ where: { userId: user.id } });
  expect(left).toMatchObject([{ domainId: data.id, level: "P2" }]);
  expect(await prisma.coreAssignment.count({ where: { userId: user.id } })).toBe(1);
  expect(await isLeveledDomain(core.id)).toBe(false);
  expect(await isLeveledDomain(data.id)).toBe(true);
});
