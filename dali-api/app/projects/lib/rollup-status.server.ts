import { prisma } from "~/lib/db.server";
import type { TaskStatus } from "~/generated/prisma/client";
import { epicRollup, storyRollup, type Rollup } from "~/projects/lib/rollup-status";

export type ProjectRollups = {
  stories: Map<string, Rollup>;
  epics: Map<string, Rollup>;
};

export async function loadProjectRollups(projectId: string): Promise<ProjectRollups> {
  const [groups, stories, epics] = await Promise.all([
    prisma.task.groupBy({ by: ["epicId", "storyId", "status"], where: { projectId } }),
    prisma.userStory.findMany({
      where: { epic: { projectId } },
      select: { id: true, epicId: true, statusOverride: true, archivedAt: true },
    }),
    prisma.epic.findMany({ where: { projectId }, select: { id: true, statusOverride: true } }),
  ]);

  const byStory = new Map<string, TaskStatus[]>();
  const looseByEpic = new Map<string, TaskStatus[]>();
  for (const g of groups) {
    const target = g.storyId ? byStory : g.epicId ? looseByEpic : null;
    const key = g.storyId ?? g.epicId;
    if (!target || !key) continue;
    const list = target.get(key) ?? [];
    list.push(g.status);
    target.set(key, list);
  }

  const storyMap = new Map<string, Rollup>();
  const storyEffectiveByEpic = new Map<string, TaskStatus[]>();
  for (const s of stories) {
    const rollup = storyRollup(byStory.get(s.id) ?? [], s.statusOverride);
    storyMap.set(s.id, rollup);
    if (s.archivedAt) continue;
    const list = storyEffectiveByEpic.get(s.epicId) ?? [];
    list.push(rollup.effective);
    storyEffectiveByEpic.set(s.epicId, list);
  }

  const epicMap = new Map<string, Rollup>();
  for (const e of epics) {
    epicMap.set(
      e.id,
      epicRollup(
        {
          storyEffective: storyEffectiveByEpic.get(e.id) ?? [],
          looseTaskStatuses: looseByEpic.get(e.id) ?? [],
        },
        e.statusOverride,
      ),
    );
  }
  return { stories: storyMap, epics: epicMap };
}
