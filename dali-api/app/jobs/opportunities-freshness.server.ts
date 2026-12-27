import { prisma } from "~/lib/db.server";
import { closeOpportunityPostsAsSystem } from "~/community/lib/opportunity-writes.server";
import { notify } from "~/lib/notify.server";
import { checkJobLinkAlive } from "~/community/lib/job-link.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";

const DAY_MS = 24 * 60 * 60 * 1000;
const ASK_SCAN_TAKE = 200;
export const LINK_CHECK_BATCH = 20;

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS);

const openSince = (cutoff: Date) => ({
  OR: [{ confirmedOpenAt: null, createdAt: { lt: cutoff } }, { confirmedOpenAt: { lt: cutoff } }],
});

export async function runOpportunitiesFreshness({ now, settings }: JobContext): Promise<JobResult> {
  const { askAfterDays, closeAfterDays, chatAskDays } = settings;

  const askCutoff = daysAgo(now, askAfterDays);
  const candidates = await prisma.opportunityPost.findMany({
    where: {
      kind: "Job",
      closedAt: null,
      stillOpenAskedAt: null,
      authorId: { not: null },
      ...openSince(askCutoff),
    },
    select: { id: true, authorId: true, role: true, companyName: true, createdAt: true, confirmedOpenAt: true },
    orderBy: { createdAt: "asc" },
    take: ASK_SCAN_TAKE,
  });

  const failures = jobFailures("opportunities-freshness");
  let asked = 0;
  for (const post of candidates) {
    if (!post.authorId) continue;
    const { count } = await prisma.opportunityPost.updateMany({
      where: {
        id: post.id,
        kind: "Job",
        closedAt: null,
        stillOpenAskedAt: null,
        ...openSince(askCutoff),
      },
      data: { stillOpenAskedAt: now },
    });
    if (count === 0) continue;
    const what = [post.role, post.companyName].filter(Boolean).join(" at ") || "your job post";
    const openSinceAt = post.confirmedOpenAt ?? post.createdAt;
    try {
      await notify({
        eventType: "opportunities.still_open",
        message: {
          vars: {
            itemDetail: `${what}. Let people know if it's still open, or it closes in ${closeAfterDays} days.`,
          },
          link: "/community/opportunities",
          dedupKey: `opportunities-still-open:${post.id}:${openSinceAt.toISOString()}`,
        },
        recipients: [{ userId: post.authorId }],
      });
      asked += 1;
    } catch (err) {
      failures.record(`post ${post.id}`, err);
      await prisma.opportunityPost
        .updateMany({ where: { id: post.id, stillOpenAskedAt: now }, data: { stillOpenAskedAt: null } })
        .catch((undoErr) => failures.record(`post ${post.id} undo ask`, undoErr));
    }
  }

  const unanswered = await closeOpportunityPostsAsSystem({
    where: {
      kind: "Job",
      closedAt: null,
      stillOpenAskedAt: { lt: daysAgo(now, closeAfterDays) },
    },
    data: { closedAt: now },
    reason: "unanswered",
  });

  const linked = await prisma.opportunityPost.findMany({
    where: { kind: "Job", closedAt: null, jobUrl: { not: null } },
    select: { id: true, jobUrl: true },
    orderBy: { linkCheckedAt: { sort: "asc", nulls: "first" } },
    take: LINK_CHECK_BATCH,
  });
  let dead = 0;
  let unknown = 0;
  for (const post of linked) {
    if (!post.jobUrl) continue;
    const status = await checkJobLinkAlive(post.jobUrl);
    if (status === "unknown") unknown += 1;
    if (status === "dead") {
      dead += await closeOpportunityPostsAsSystem({
        where: { id: post.id, closedAt: null },
        data: { closedAt: now, linkCheckedAt: now },
        reason: "dead_link",
      });
    } else {
      await prisma.opportunityPost.updateMany({
        where: { id: post.id, closedAt: null },
        data: { linkCheckedAt: now },
      });
    }
  }

  const chats = await closeOpportunityPostsAsSystem({
    where: { kind: "ChatAsk", closedAt: null, createdAt: { lt: daysAgo(now, chatAskDays) } },
    data: { closedAt: now },
    reason: "expired",
  });

  return {
    items: asked + unanswered + dead + chats,
    ...failures.result(),
    note: `asked ${asked}, closed ${unanswered}, dead links ${dead}, unknown ${unknown}, chat asks ${chats}`,
  };
}
