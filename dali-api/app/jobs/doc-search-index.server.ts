import type { JobContext, JobResult } from "~/jobs/registry";
import { prisma } from "~/lib/db.server";
import { isDecodeFailure, stateToBlocks } from "~/collab/read";
import { blocksToPlainText } from "~/components/doc/schema/configs";
import { indexPageBody, markPageIndexed } from "~/lib/doc-search.server";
import { jobFailures } from "~/lib/job-failures.server";

const STATE_CHUNK = 25;

export async function runDocSearchIndex(ctx: JobContext): Promise<JobResult> {
  const batchSize = ctx.settings.batchSize;

  const rows = await prisma.$queryRaw<
    { pageId: string; name: string; updatedAt: Date; total: bigint }[]
  >`
    SELECT p.id AS "pageId", cd.name, cd."updatedAt", count(*) OVER () AS total
    FROM "Page" p
    JOIN "CollabDocument" cd ON cd.name = COALESCE(p."contentDocId", 'doc:' || p.id || ':body')
    LEFT JOIN "PageSearchIndex" psi ON psi."pageId" = p.id
    WHERE p."archivedAt" IS NULL
      AND (psi."sourceUpdatedAt" IS NULL OR psi."sourceUpdatedAt" < cd."updatedAt")
    ORDER BY cd."updatedAt" ASC
    LIMIT ${batchSize}
  `;
  if (rows.length === 0) return { items: 0, note: "index up to date" };

  const totalStale = Number(rows[0].total);
  const failures = jobFailures("doc-search-index");
  let indexedCount = 0;

  for (let i = 0; i < rows.length; i += STATE_CHUNK) {
    const chunk = rows.slice(i, i + STATE_CHUNK);
    const states = await prisma.collabDocument.findMany({
      where: { name: { in: chunk.map((c) => c.name) } },
      select: { name: true, state: true },
    });
    const stateByName = new Map(states.map((s) => [s.name, s.state]));

    for (const entry of chunk) {
      const state = stateByName.get(entry.name);
      if (!state) continue;
      try {
        const decoded = stateToBlocks(new Uint8Array(state));
        if (isDecodeFailure(decoded)) {
          // Stamped so a corrupt doc is reported once per edit instead of re-picked every run.
          await markPageIndexed(entry.pageId, entry.updatedAt);
          failures.record(`page ${entry.pageId}`, new Error("stored state failed to decode"));
          continue;
        }
        await indexPageBody(entry.pageId, blocksToPlainText(decoded.blocks), entry.updatedAt);
        indexedCount += 1;
      } catch (err) {
        failures.record(`page ${entry.pageId}`, err);
      }
    }
  }

  const deferred = totalStale - rows.length;
  return {
    items: indexedCount,
    ...failures.result(),
    note:
      `indexed ${indexedCount} page${indexedCount === 1 ? "" : "s"}` +
      (failures.count > 0 ? `, ${failures.count} failed` : "") +
      (deferred > 0 ? `, ${deferred} left for the next run` : ""),
  };
}
