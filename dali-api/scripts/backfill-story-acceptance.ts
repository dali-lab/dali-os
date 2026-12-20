/**
 * Adds each story's acceptance criteria to its "Done when" checklist, one
 * unchecked item per line, skipping lines already on the checklist. Safe to
 * re-run. Dry run by default.
 *
 * Usage:
 *   npx tsx --env-file .env scripts/backfill-story-acceptance.ts                # dry run (local)
 *   npx tsx --env-file .env scripts/backfill-story-acceptance.ts --prod         # dry run (prod)
 *   npx tsx --env-file .env scripts/backfill-story-acceptance.ts --prod --commit
 */
import { PrismaClient } from "../app/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { backfillStoryAcceptance } from "./lib/story-acceptance-backfill";

const COMMIT = process.argv.includes("--commit");
const USE_PROD = process.argv.includes("--prod");
const envName = USE_PROD ? "PROD_DATABASE_URL" : "DATABASE_URL";
const connectionString = process.env[envName];
if (!connectionString) {
  console.error(`${envName} is not set.`);
  process.exit(1);
}
try {
  console.log(`Target: ${envName} (${new URL(connectionString).hostname})\n`);
} catch {
  console.log(`Target: ${envName}\n`);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

async function main() {
  console.log(
    COMMIT
      ? "COMMIT mode: checklists will be written.\n"
      : "DRY RUN: nothing will be written. Re-run with --commit to apply.\n",
  );
  const result = await backfillStoryAcceptance(prisma, { commit: COMMIT, log: (line) => console.log(line) });
  console.log(
    `\nScanned ${result.scanned} stories with acceptance criteria; ${result.updated} ${COMMIT ? "updated" : "would update"}, ${result.itemsAdded} items added.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
