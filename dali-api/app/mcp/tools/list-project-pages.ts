import { prisma } from "~/lib/db.server";
import { MAX_PAGE_DEPTH } from "~/lib/pages.server";
import { getPageAccess, getPageAccessBulk, layerRowsById, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { canEditProject } from "./access";
import { pageArray, pageProps, type PageArgs } from "~/mcp/pagination";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 200 };

export const LIST_PROJECT_PAGES_TOOL = {
  name: "list_project_pages",
  description:
    "List the pages you can open in a project's workspace (overview, PRD, retros, free-form docs) as a tree. Excludes archived pages unless includeArchived is true, which needs edit access to the project. Each top-level page carries its whole subtree. Pass page.nextCursor as cursor to read the next page of top-level pages until page.hasMore is false; page.total counts top-level pages. Includes the project's Overview and PRD page ids on the project itself.",
  inputSchema: {
    type: "object" as const,
    properties: {
      projectId: { type: "string", minLength: 1 },
      includeArchived: { type: "boolean" },
      ...pageProps(PAGE_LIMITS),
    },
    required: ["projectId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = PageArgs & { projectId: string; includeArchived?: boolean };

export class ListProjectPagesError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ListProjectPagesError";
  }
}

export async function runListProjectPages(callerId: string, input: Input) {
  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { id: true, overviewPageId: true, prdPageId: true },
  });
  if (!project) throw new ListProjectPagesError("Project not found", 404);
  if (input.includeArchived && !(await canEditProject(callerId, project.id))) {
    throw new ListProjectPagesError("Forbidden", 403);
  }

  const rows = await prisma.page.findMany({
    where: {
      workspaceType: "Project",
      workspaceId: input.projectId,
      ...(input.includeArchived ? {} : { archivedAt: null }),
    },
    orderBy: [{ parentPageId: "asc" }, { position: "asc" }],
    select: {
      ...PAGE_ACCESS_SELECT,
      title: true,
      kind: true,
      iconEmoji: true,
      position: true,
    },
  });
  const access = await getPageAccessBulk(
    callerId,
    rows,
    undefined,
    { includeArchived: input.includeArchived === true },
    layerRowsById(rows),
  );
  const pages = rows.filter((r) => access.get(r.id)?.canView);
  const visibleIds = new Set(pages.map((p) => p.id));

  type Node = {
    id: string;
    title: string;
    kind: string;
    iconEmoji: string | null;
    position: number;
    archivedAt: string | null;
    children: Node[];
  };

  const byParent = new Map<string | null, Node[]>();
  for (const p of pages) {
    const node: Node = {
      id: p.id,
      title: p.title,
      kind: p.kind,
      iconEmoji: p.iconEmoji,
      position: p.position,
      archivedAt: p.archivedAt?.toISOString() ?? null,
      children: [],
    };
    const key = p.parentPageId && visibleIds.has(p.parentPageId) ? p.parentPageId : null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key)!.push(node);
  }
  function attach(node: Node, depth: number) {
    if (depth >= MAX_PAGE_DEPTH) return;
    node.children = byParent.get(node.id) ?? [];
    for (const child of node.children) attach(child, depth + 1);
  }
  const allRoots = byParent.get(null) ?? [];
  for (const root of allRoots) attach(root, 0);
  const { rows: roots, page } = pageArray(allRoots, input, PAGE_LIMITS);

  const [overviewPageId, prdPageId] = await Promise.all(
    [project.overviewPageId, project.prdPageId].map(async (id) => {
      if (!id) return null;
      if (visibleIds.has(id)) return id;
      if (rows.some((r) => r.id === id)) return null;
      return (await getPageAccess(callerId, id)).canView ? id : null;
    }),
  );

  return {
    overviewPageId,
    prdPageId,
    pages: roots,
    page,
  };
}
