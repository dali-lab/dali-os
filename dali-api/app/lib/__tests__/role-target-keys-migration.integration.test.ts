import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";

const migration = readFileSync(join(process.cwd(), "prisma/migrations/20261210120000_rename_role_target_keys/migration.sql"), "utf8");
const statements = migration
  .split(/;\s*\n/)
  .map((s) => s.replace(/^(\s*--.*\n)+/gm, "").trim())
  .filter(Boolean);

async function run() {
  for (const sql of statements) await prisma.$executeRawUnsafe(sql);
}

const WINDOW = { startsAt: new Date("2026-01-01"), endsAt: new Date("2026-02-01") };

async function author() {
  return prisma.user.create({ data: { email: "author@example.com", firstName: "A", lastName: "Uthor" } });
}

describe("role target keys migration", () => {
  it("renames isAlumni on feature flags and keeps the other roles", async () => {
    await prisma.featureFlag.create({ data: { key: "f1", roles: ["isCore", "isAlumni"] } });
    await prisma.featureFlag.create({ data: { key: "f2", roles: ["isAdmin"] } });

    await run();

    const rows = await prisma.featureFlag.findMany({ where: { key: { in: ["f1", "f2"] } }, orderBy: { key: "asc" } });
    expect(rows.map((r) => r.roles)).toEqual([["isCore", "hasAlumniView"], ["isAdmin"]]);
  });

  it("renames isAlumni in activity audiences", async () => {
    const user = await author();
    await prisma.activity.create({
      data: { kind: "Game", name: "a", createdById: user.id, audienceRoles: ["isAlumni", "isStaff"], ...WINDOW },
    });

    await run();

    expect((await prisma.activity.findFirstOrThrow()).audienceRoles).toEqual(["hasAlumniView", "isStaff"]);
  });

  it("moves banners that targeted current members to isCurrentMember and renames isAlumni", async () => {
    const user = await author();
    await prisma.banner.create({ data: { name: "b1", createdById: user.id, roles: ["isLabMember", "isAlumni"], ...WINDOW } });
    await prisma.banner.create({ data: { name: "b2", createdById: user.id, roles: ["isCore"], ...WINDOW } });

    await run();

    const rows = await prisma.banner.findMany({ orderBy: { name: "asc" } });
    expect(rows.map((r) => r.roles)).toEqual([["isCurrentMember", "hasAlumniView"], ["isCore"]]);
  });

  it("changes nothing on a second run", async () => {
    await prisma.featureFlag.create({ data: { key: "f3", roles: ["isAlumni"] } });
    await run();
    await run();
    expect((await prisma.featureFlag.findUniqueOrThrow({ where: { key: "f3" } })).roles).toEqual(["hasAlumniView"]);
  });
});
