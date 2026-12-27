import { prisma } from "~/lib/db.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { currentTerm } from "~/lib/roles";
import { activateVersion } from "~/signing/lib/activate.server";

export async function runSigningIssuance(_ctx: JobContext): Promise<JobResult> {
  const term = await currentTerm();
  if (!term) return { note: "no current term" };
  const scopeKey = `term:${term.id}`;

  const docs = await prisma.signingDocument.findMany({
    where: {
      cadence: "PerTerm",
      archivedAt: null,
      bindings: { some: {} },
    },
    select: {
      id: true,
      bindings: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { versionId: true, rescindedAt: true },
      },
    },
  });

  const failures = jobFailures("signing-issuance");
  let created = 0;
  for (const doc of docs) {
    const latest = doc.bindings[0];
    if (!latest || latest.rescindedAt) continue;
    const { versionId } = latest;

    try {
      const existing = await prisma.signingBinding.findUnique({
        where: { documentId_scopeKey: { documentId: doc.id, scopeKey } },
        select: { id: true },
      });
      if (existing) continue;

      const result = await activateVersion({
        documentId: doc.id,
        versionId,
        userId: null,
        termId: term.id,
      });
      if ("error" in result) throw new Error(result.error);
      created++;
    } catch (err) {
      failures.record(`document ${doc.id}`, err);
    }
  }

  return {
    items: created,
    ...failures.result(),
    note: created > 0 ? `${created} binding(s) issued for ${term.code}` : undefined,
  };
}
