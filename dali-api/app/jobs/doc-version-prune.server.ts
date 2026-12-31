import type { JobContext, JobResult } from "~/jobs/registry";
import { prisma, Prisma } from "~/lib/db.server";
import { APPLICATION_TZ } from "~/lib/timezone";
import { AUTOMATIC_VERSION_LABELS } from "~/collab/version-labels";

const DAY_MS = 86_400_000;
export const VERSIONS_PER_BATCH = 500;
const RUN_BUDGET_MS = 60_000;

type Totals = { versions: number; bytes: number };

function extraVersions({ now, settings }: Pick<JobContext, "now" | "settings">) {
  const before = (days: number) => Prisma.sql`${new Date(now.getTime() - days * DAY_MS).toISOString()}::timestamp`;
  const hourly = before(settings.keepAllDays);
  const daily = before(settings.hourlyUntilDays);
  const monthly = before(settings.dailyUntilDays);
  const localTime = Prisma.sql`"createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${APPLICATION_TZ}::text`;
  return Prisma.sql`
    SELECT id, "keeperId", "createdAt" FROM (
      SELECT id, "createdAt",
        first_value(id) OVER (PARTITION BY name, period ORDER BY "createdAt" DESC, id DESC) AS "keeperId"
      FROM (
        SELECT id, name, "createdAt",
          CASE
            WHEN "createdAt" < ${monthly} THEN 'month ' || to_char(${localTime}, 'YYYY-MM')
            WHEN "createdAt" < ${daily} THEN 'day ' || to_char(${localTime}, 'YYYY-MM-DD')
            ELSE 'hour ' || to_char("createdAt", 'YYYY-MM-DD HH24')
          END AS period
        FROM "CollabDocumentVersion"
        WHERE "createdAt" < ${hourly}
          AND (label IS NULL OR (label = ANY(${AUTOMATIC_VERSION_LABELS}) AND "createdAt" < ${daily}))
      ) aged
    ) ranked
    WHERE id <> "keeperId"`;
}

async function countExtras(ctx: JobContext): Promise<Totals> {
  const [row] = await prisma.$queryRaw<Totals[]>`
    WITH extra AS (${extraVersions(ctx)})
    SELECT count(*)::int AS versions,
      coalesce(sum(pg_column_size(v.state) + pg_column_size(v."plainText")), 0)::float8 AS bytes
    FROM "CollabDocumentVersion" v JOIN extra ON extra.id = v.id`;
  return row;
}

async function deleteBatch(ctx: JobContext): Promise<Totals> {
  const [row] = await prisma.$queryRaw<Totals[]>`
    WITH extra AS (${extraVersions(ctx)} ORDER BY "createdAt", id LIMIT ${VERSIONS_PER_BATCH}),
    removed AS (
      DELETE FROM "CollabDocumentVersion" v USING extra
      WHERE v.id = extra.id AND (v.label IS NULL OR v.label = ANY(${AUTOMATIC_VERSION_LABELS}))
      RETURNING extra."keeperId", v."authorIds", v.sources,
        pg_column_size(v.state) + pg_column_size(v."plainText") AS bytes
    ),
    credited AS (
      UPDATE "CollabDocumentVersion" k
      SET "authorIds" = ARRAY(
          SELECT DISTINCT unnest(k."authorIds") UNION SELECT unnest(r."authorIds") FROM removed r WHERE r."keeperId" = k.id
        ),
        sources = ARRAY(
          SELECT DISTINCT unnest(k.sources) UNION SELECT unnest(r.sources) FROM removed r WHERE r."keeperId" = k.id
        )
      WHERE k.id IN (SELECT "keeperId" FROM removed)
    )
    SELECT count(*)::int AS versions, coalesce(sum(bytes), 0)::float8 AS bytes FROM removed`;
  return row;
}

const describe = ({ versions, bytes }: Totals) =>
  `${versions} old version${versions === 1 ? "" : "s"} (${(bytes / 1_000_000).toFixed(1)} MB)`;

export async function runDocVersionPrune(ctx: JobContext): Promise<JobResult> {
  if (ctx.settings.deleteVersions !== 1) {
    return { items: 0, note: `Report only: would delete ${describe(await countExtras(ctx))}. Nothing was deleted.` };
  }

  const started = Date.now();
  const total: Totals = { versions: 0, bytes: 0 };
  let batch: Totals;
  do {
    batch = await deleteBatch(ctx);
    total.versions += batch.versions;
    total.bytes += batch.bytes;
  } while (batch.versions === VERSIONS_PER_BATCH && Date.now() - started < RUN_BUDGET_MS);

  const more = batch.versions === VERSIONS_PER_BATCH ? " The rest goes next run." : "";
  return { items: total.versions, note: `Deleted ${describe(total)}.${more}` };
}
