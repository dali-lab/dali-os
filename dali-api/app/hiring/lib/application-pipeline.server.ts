import type { ApplicationWhereInput } from "~/generated/prisma/models/Application";
import { prisma } from "~/lib/db.server";
import { applicationState, type StatusUpdateLike } from "./application-pipeline-filter";

// Prisma can't compare two status rows in a where, so applications that came back are found by id.
async function reopenedIds(scope: ApplicationWhereInput): Promise<{ drafts: string[]; submitted: string[] }> {
  const rows = await prisma.applicationStatusUpdate.findMany({
    where: { application: { AND: [scope, { statusUpdates: { some: { newStatus: "Withdrawn" } } }] } },
    select: { applicationId: true, newStatus: true, createdAt: true },
  });
  const byApplication = new Map<string, StatusUpdateLike[]>();
  for (const row of rows) {
    byApplication.set(row.applicationId, [...(byApplication.get(row.applicationId) ?? []), row]);
  }
  const inState = (state: string) =>
    [...byApplication].filter(([, updates]) => applicationState(updates) === state).map(([id]) => id);
  return { drafts: inState("Draft"), submitted: inState("Submitted") };
}

function orReturned(scope: ApplicationWhereInput, never: ApplicationWhereInput, returned: string[]): ApplicationWhereInput {
  return returned.length === 0 ? { ...scope, ...never } : { AND: [scope, { OR: [never, { id: { in: returned } }] }] };
}

/** Submitted, not withdrawn now, and sent again if it was reopened. */
export async function inReviewWhere(scope: ApplicationWhereInput): Promise<ApplicationWhereInput> {
  const { submitted } = await reopenedIds(scope);
  return orReturned(
    scope,
    {
      statusUpdates: { some: { newStatus: "Submitted" } },
      NOT: { statusUpdates: { some: { newStatus: "Withdrawn" } } },
    },
    submitted,
  );
}

/** Started or submitted, and not withdrawn now. */
export async function notWithdrawnWhere(scope: ApplicationWhereInput): Promise<ApplicationWhereInput> {
  const { drafts, submitted } = await reopenedIds(scope);
  return orReturned(scope, { statusUpdates: { none: { newStatus: "Withdrawn" } } }, [...drafts, ...submitted]);
}

/** Not submitted yet, or reopened and not sent again. */
export async function unsubmittedWhere(scope: ApplicationWhereInput): Promise<ApplicationWhereInput> {
  const { drafts } = await reopenedIds(scope);
  return orReturned(scope, { statusUpdates: { none: { newStatus: { in: ["Submitted", "Withdrawn"] } } } }, drafts);
}
