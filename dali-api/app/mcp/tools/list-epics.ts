import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { USER_NAME_SELECT } from "~/lib/prisma-shapes";
import { TASK_STATUSES, type TaskStatus } from "~/projects/lib/task-board";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { pageArray, pageProps, type PageArgs } from "../pagination";
import { rollupFields } from "./_status-override";
import { requireBoardRead } from "./access";
import { McpNotFoundError } from "../errors";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 200 };

export const LIST_EPICS_TOOL = {
  name: "list_epics",
  description:
    "List a project's epics with their user stories. Ordered by position. Each epic and story carries status (the effective status: the pinned statusOverride if set, else computedStatus rolled up from its tasks), computedStatus and statusOverride. The status filter matches the effective status. Stories also carry their checklist and commentCount. Pass page.nextCursor as cursor to read the next page of epics until page.hasMore is false. Each epic carries all of its stories, plus its owner, successMetric and archivedAt. An epic with no weeks set is still listed, with startsAt and endsAt null (the Not scheduled group on the Timeline). Archived epics, and archived stories, are left out unless includeArchived is true.",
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
  const [fetched, rollups] = await Promise.all([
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
        stories: {
          where: live,
          orderBy: { position: "asc" },
          select: {
            id: true,
            title: true,
            notes: true,
            checklist: true,
            archivedAt: true,
            _count: { select: { comments: true } },
          },
        },
      },
    }),
    loadProjectRollups(input.projectId),
  ]);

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
    stories: e.stories.map((s) => ({
      id: s.id,
      title: s.title,
      notes: s.notes,
      ...rollupFields(rollups.stories.get(s.id) ?? { computed: "Backlog", override: null, effective: "Backlog" }),
      checklist: s.checklist ?? [],
      commentCount: s._count?.comments ?? 0,
      archivedAt: s.archivedAt?.toISOString() ?? null,
    })),
  }));
  const { rows, page } = pageArray(
    wanted ? shaped.filter((e) => wanted.has(e.status)) : shaped,
    input,
    PAGE_LIMITS,
  );
  return { page, epics: rows };
}
