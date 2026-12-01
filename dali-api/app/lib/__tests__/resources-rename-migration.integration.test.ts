import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";

const migration = readFileSync(join(process.cwd(), "prisma/migrations/20261130180000_stories_and_resources_rename/migration.sql"), "utf8");
const flagStatements = migration
  .split(/;\s*\n/)
  .map((s) => s.replace(/^(\s*--.*\n)+/gm, "").trim())
  .filter((s) => s.includes('"FeatureFlag"'));

async function run() {
  for (const sql of flagStatements) await prisma.$executeRawUnsafe(sql);
}

describe("stories and resources rename migration: feature flag", () => {
  it("has statements to run", () => {
    expect(flagStatements).toHaveLength(2);
  });

  it("renames resource-hub over a leftover resources row and keeps the hub's targeting", async () => {
    await prisma.featureFlag.create({ data: { key: "resources", enabled: false } });
    await prisma.featureFlag.create({ data: { key: "resource-hub", enabled: true, roles: ["isCore"] } });

    await run();

    const rows = await prisma.featureFlag.findMany({ where: { key: { in: ["resources", "resource-hub"] } } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: "resources", enabled: true, roles: ["isCore"] });
  });

  it("renames resource-hub when no leftover row exists", async () => {
    await prisma.featureFlag.create({ data: { key: "resource-hub", enabled: true, everyone: true } });

    await run();

    const rows = await prisma.featureFlag.findMany({ where: { key: { in: ["resources", "resource-hub"] } } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: "resources", everyone: true });
  });
});
