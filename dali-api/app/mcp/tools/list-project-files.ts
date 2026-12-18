import { prisma } from "~/lib/db.server";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { canEditProject } from "./access";
import { pageArray, pageProps, type PageArgs } from "../pagination";

const PAGE_LIMITS = { defaultLimit: 50, maxLimit: 200 };

export const LIST_PROJECT_FILES_TOOL = {
  name: "list_project_files",
  description:
    "List the files you can open in a project (current version metadata). Excludes archived files unless includeArchived is true, which needs edit access to the project. Most recently updated first. Pass page.nextCursor as cursor to read the next page until page.hasMore is false.",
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

export class ListProjectFilesError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ListProjectFilesError";
  }
}

export async function runListProjectFiles(callerId: string, input: Input) {
  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { id: true },
  });
  if (!project) throw new ListProjectFilesError("Project not found", 404);
  if (input.includeArchived && !(await canEditProject(callerId, project.id))) {
    throw new ListProjectFilesError("Forbidden", 403);
  }

  const fetched = await prisma.projectFile.findMany({
    where: {
      projectId: input.projectId,
      ...(input.includeArchived ? {} : { archivedAt: null }),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      title: true,
      archivedAt: true,
      createdAt: true,
      updatedAt: true,
      projectId: true,
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
      currentVersion: {
        select: {
          id: true,
          fileName: true,
          contentType: true,
          sizeBytes: true,
          createdAt: true,
        },
      },
    },
  });
  const visible = await filterViewableFiles(callerId, fetched);
  const { rows: files, page } = pageArray(visible, input, PAGE_LIMITS);

  return {
    page,
    files: files.map((f) => ({
      id: f.id,
      title: f.title,
      archivedAt: f.archivedAt?.toISOString() ?? null,
      createdAt: f.createdAt.toISOString(),
      updatedAt: f.updatedAt.toISOString(),
      currentVersion: f.currentVersion
        ? {
            id: f.currentVersion.id,
            fileName: f.currentVersion.fileName,
            contentType: f.currentVersion.contentType,
            sizeBytes: f.currentVersion.sizeBytes,
            uploadedAt: f.currentVersion.createdAt.toISOString(),
          }
        : null,
    })),
  };
}
