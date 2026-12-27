import { prisma } from "~/lib/db.server";
import type { PageKind, WorkspaceType } from "~/generated/prisma/client";

export type NamePlace = {
  workspaceType: WorkspaceType;
  workspaceId: string | null;
  /** The folder it sits in; for a file, its `folderPageId`. Null is the workspace's top level. */
  parentPageId: string | null;
};

export type NameCheck = NamePlace & {
  kind: PageKind | "File";
  title: string;
  /** The row being renamed or moved, which never counts as a clash with itself. */
  excludeId?: string;
};

const MAX_SUFFIX = 1000;

/** "Untitled" becomes "Untitled 2", and "report.pdf" becomes "report (2).pdf". */
export function suffixedTitle(title: string, n: number, kind: NameCheck["kind"]): string {
  if (kind !== "File") return `${title} ${n}`;
  const dot = title.lastIndexOf(".");
  if (dot <= 0 || title.length - dot > 12) return `${title} (${n})`;
  return `${title.slice(0, dot)} (${n})${title.slice(dot)}`;
}

function stemOf(title: string, kind: NameCheck["kind"]): string {
  if (kind !== "File") return title;
  const dot = title.lastIndexOf(".");
  return dot <= 0 || title.length - dot > 12 ? title : title.slice(0, dot);
}

async function siblingTitles(input: NameCheck, prefix: string): Promise<string[]> {
  const startsWith = { title: { startsWith: prefix, mode: "insensitive" as const } };
  const notSelf = input.excludeId ? { id: { not: input.excludeId } } : {};
  if (input.kind === "File") {
    const rows = await prisma.projectFile.findMany({
      where: {
        ...(input.workspaceType === "Project"
          ? { projectId: input.workspaceId }
          : { workspaceType: input.workspaceType, workspaceId: input.workspaceId }),
        folderPageId: input.parentPageId,
        archivedAt: null,
        ...startsWith,
        ...notSelf,
      },
      select: { title: true },
    });
    return rows.map((r) => r.title);
  }
  const rows = await prisma.page.findMany({
    where: {
      workspaceType: input.workspaceType,
      workspaceId: input.workspaceId,
      parentPageId: input.parentPageId,
      ...(input.parentPageId ? { parent: { kind: { not: "Notebook" as const } } } : {}),
      kind: input.kind,
      archivedAt: null,
      isTemplate: false,
      ...startsWith,
      ...notSelf,
    },
    select: { title: true },
  });
  return rows.map((r) => r.title);
}

/** The title to store: the requested one when free, else the first numbered variant that is. Anything inside a notebook keeps its title, since its notes are told apart by date. */
export async function uniqueTitle(input: NameCheck): Promise<string> {
  const title = input.title.trim();
  const taken = new Set((await siblingTitles(input, stemOf(title, input.kind))).map((t) => t.toLowerCase()));
  if (!taken.has(title.toLowerCase())) return title;
  for (let n = 2; n <= MAX_SUFFIX; n++) {
    const candidate = suffixedTitle(title, n, input.kind);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return suffixedTitle(title, Date.now(), input.kind);
}
