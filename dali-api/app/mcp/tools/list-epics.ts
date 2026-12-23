import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { USER_NAME_SELECT } from "~/lib/prisma-shapes";
import { TASK_STATUSES, type TaskStatus } from "~/projects/lib/task-board";
import { blockersOf, buildDependencyIndex, dateConflicts, type DependencyNode, type Span } from "~/projects/lib/blocked";
import { buildTimelineEpics } from "~/projects/lib/timeline-epics";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { pageArray, pageProps, type PageArgs } from "../pagination";
import { rollupFields } from "./_status-override";
import { requireBoardRead } from "./access";
import { McpNotFoundError } from "../errors";
import { epicAttention, type EpicTask } from "~/projects/lib/attention";
import { attentionSettingsFor } from "./_attention";
import { gridSprints, loadBoardGrid } from "./_board-sprints";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 200 };

export const LIST_EPICS_TOOL = {
  name: "list_epics",
  description:
    "List a project's epics with their user stories. Ordered by position. Each epic and story carries status (the effective status: the pinned statusOverride if set, else computedStatus rolled up from its tasks), computedStatus and statusOverride. The status filter matches the effective status. Stories also carry their checklist and commentCount. Pass page.nextCursor as cursor to read the next page of epics until page.hasMore is false. Each epic and story also carries dependsOn (ids of what it waits on), blocked (true while any of them is not Done or Cancelled) and dateConflicts ([{ blockerId, startsBeforeBlockerEnds: true }] for each one it is scheduled to start before it ends, using the dates the Timeline draws). Each epic carries all of its stories, plus its owner, successMetric and archivedAt. An epic with no weeks set is still listed, with startsAt and endsAt null (the Not scheduled group on the Timeline). Archived epics, and archived stories, are left out unless includeArchived is true. With the Progress attention flag on, each epic also carries attention: a list of past-end (its end date has passed with tasks still open) and no-tasks (running for a week with no tasks).",
  inputSchema: {
    type: "object" as const,
    properties: {
      projectId: { type: "string", minLength: 1 },
      status: {
        type: "array",
        items: {
          type: "string",
          enum: TASK_STATUSES as unknown as string[],
        },
        maxItems: TASK_STATUSES.length,
      },
      includeArchived: { type: "boolean", default: false },
      ...pageProps(PAGE_LIMITS),
    },
    required: ["projectId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = PageArgs & { projectId: string; status?: TaskStatus[]; includeArchived?: boolean };

export async function runListEpics(callerId: string, input: Input) {
  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { kind: true },
  });
  if (!project) throw new McpNotFoundError("Project not found");
  await requireBoardRead(callerId, project.kind);
  const live = input.includeArchived ? {} : { archivedAt: null };
  const [fetched, rollups, planTasks, settings] = await Promise.all([
    prisma.epic.findMany({
      where: { projectId: input.projectId, ...live },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      select: {
        id: true,
        title: true,
        description: true,
        startsAt: true,
        endsAt: true,
        successMetric: true,
        archivedAt: true,
        owner: { select: USER_NAME_SELECT },
        dependencies: { select: { dependsOnEpicId: true } },
        stories: {
          where: live,
          orderBy: { position: "asc" },
          select: {
            id: true,
            title: true,
            notes: true,
            checklist: true,
            archivedAt: true,
            startsAt: true,
            endsAt: true,
            dependencies: { select: { dependsOnStoryId: true } },
            _count: { select: { comments: true } },
          },
        },
      },
    }),
    loadProjectRollups(input.projectId),
    prisma.task.findMany({
      where: { projectId: input.projectId, archivedAt: null },
      select: { id: true, epicId: true, storyId: true, startsAt: true, dueAt: true, status: true, sprintStartsOn: true },
    }),
    attentionSettingsFor(callerId),
  ]);
  const now = new Date();
  const sprints = settings
    ? await loadBoardGrid(input.projectId, now).then((g) => (g ? gridSprints(g) : []))
    : [];
  const storyEpic = new Map(fetched.flatMap((e) => e.stories.map((s) => [s.id, e.id] as const)));
  const epicTasks = new Map<string, EpicTask[]>();
  for (const t of planTasks) {
    const epicId = t.epicId ?? (t.storyId ? storyEpic.get(t.storyId) : undefined);
    if (!epicId) continue;
    const list = epicTasks.get(epicId) ?? [];
    list.push({ status: t.status, dueAt: t.dueAt, startsAt: t.startsAt, sprintStartsOn: t.sprintStartsOn ? t.sprintStartsOn.getTime() : null });
    epicTasks.set(epicId, list);
  }

  const statusOf = (rollup: { effective: string } | undefined) => rollup?.effective ?? "Backlog";
  const nodes: DependencyNode[] = fetched.flatMap((e) => [
    {
      id: e.id,
      title: e.title,
      status: statusOf(rollups.epics.get(e.id)),
      dependsOn: e.dependencies.map((d) => d.dependsOnEpicId),
      archived: e.archivedAt !== null,
    },
    ...e.stories.map((s) => ({
      id: s.id,
      title: s.title,
      status: statusOf(rollups.stories.get(s.id)),
      dependsOn: s.dependencies.map((d) => d.dependsOnStoryId),
      archived: s.archivedAt !== null,
    })),
  ]);
  const index = buildDependencyIndex(nodes);
  const spans = new Map<string, Span>(
    buildTimelineEpics({
      epics: fetched,
      tasks: planTasks,
      includeTasks: false,
    }).flatMap((e): [string, Span][] => [[e.id, e], ...e.stories.map((s): [string, Span] => [s.id, s])]),
  );
  const dependencyFields = (id: string) => {
    const node = index.get(id)!;
    const span = spans.get(id) ?? { startsAt: null, endsAt: null };
    return {
      dependsOn: [...node.dependsOn],
      blocked: blockersOf(node, index).length > 0,
      dateConflicts: dateConflicts({ dependsOn: node.dependsOn, ...span }, spans),
    };
  };

  const wanted = input.status && input.status.length > 0 ? new Set<string>(input.status) : null;
  const shaped = fetched.map((e) => ({
    id: e.id,
    title: e.title,
    description: e.description,
    ...rollupFields(rollups.epics.get(e.id) ?? { computed: "Backlog", override: null, effective: "Backlog" }),
    startsAt: e.startsAt?.toISOString() ?? null,
    endsAt: e.endsAt?.toISOString() ?? null,
    owner: e.owner ? { id: e.owner.id, name: fullName(e.owner) } : null,
    successMetric: e.successMetric ?? null,
    archivedAt: e.archivedAt?.toISOString() ?? null,
    ...dependencyFields(e.id),
    ...(settings
      ? {
          attention: epicAttention(
            {
              id: e.id,
              startsAt: e.startsAt,
              endsAt: e.endsAt,
              archived: e.archivedAt !== null,
              closed: ["Done", "Cancelled"].includes(rollups.epics.get(e.id)?.effective ?? ""),
            },
            epicTasks.get(e.id) ?? [],
            sprints,
            now.getTime(),
          ).map((a) => a.reason),
        }
      : {}),
    stories: e.stories.map((s) => ({
      id: s.id,
      title: s.title,
      notes: s.notes,
      ...rollupFields(rollups.stories.get(s.id) ?? { computed: "Backlog", override: null, effective: "Backlog" }),
      checklist: s.checklist ?? [],
      commentCount: s._count?.comments ?? 0,
      archivedAt: s.archivedAt?.toISOString() ?? null,
      ...dependencyFields(s.id),
    })),
  }));
  const { rows, page } = pageArray(
    wanted ? shaped.filter((e) => wanted.has(e.status)) : shaped,
    input,
    PAGE_LIMITS,
  );
  return { page, epics: rows };
}
