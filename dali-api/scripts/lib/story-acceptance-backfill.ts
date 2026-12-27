import { appendAcceptanceCriteria, readStoryChecklist } from "../../app/projects/lib/story-acceptance";
import type { ChecklistItem } from "../../app/projects/lib/task-checklist";

type StoryRow = { id: string; acceptanceCriteria: string | null; checklist: unknown };

export type BackfillDb = {
  userStory: {
    findMany(args: {
      where: { acceptanceCriteria: { not: null } };
      select: { id: true; acceptanceCriteria: true; checklist: true };
      orderBy: { id: "asc" };
      take: number;
      skip?: number;
      cursor?: { id: string };
    }): Promise<StoryRow[]>;
    update(args: { where: { id: string }; data: { checklist: ChecklistItem[] } }): Promise<unknown>;
  };
};

export type BackfillResult = { scanned: number; updated: number; itemsAdded: number };

export async function backfillStoryAcceptance(
  db: BackfillDb,
  opts: { commit: boolean; batchSize?: number; log?: (line: string) => void },
): Promise<BackfillResult> {
  const take = opts.batchSize ?? 200;
  const result: BackfillResult = { scanned: 0, updated: 0, itemsAdded: 0 };
  let cursor: string | undefined;
  for (;;) {
    const rows = await db.userStory.findMany({
      where: { acceptanceCriteria: { not: null } },
      select: { id: true, acceptanceCriteria: true, checklist: true },
      orderBy: { id: "asc" },
      take,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    for (const row of rows) {
      result.scanned++;
      const before = readStoryChecklist(row.checklist).length;
      const merged = appendAcceptanceCriteria(row.checklist, row.acceptanceCriteria);
      const added = merged.length - before;
      if (added === 0) continue;
      result.updated++;
      result.itemsAdded += added;
      opts.log?.(`${row.id}: +${added} item${added === 1 ? "" : "s"}`);
      if (opts.commit) {
        await db.userStory.update({ where: { id: row.id }, data: { checklist: merged } });
      }
    }
    if (rows.length < take) break;
    cursor = rows[rows.length - 1].id;
  }
  return result;
}
