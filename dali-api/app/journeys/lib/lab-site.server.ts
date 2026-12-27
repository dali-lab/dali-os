import { prisma, type Prisma } from "~/lib/db.server";
import { ENTRY_FILE } from "./file-tree";
import { getModule } from "./journey";
import type { JourneyResult, JourneyViewer } from "./journeys.server";
import { buildLabDocument } from "./lab-runtime";
import type { JourneyContent, LabFiles } from "./types";

const MAX_SITE_CHARS = 1_000_000;

export interface LabSite {
  id: string;
  files: LabFiles;
}

const fail = (status: number, error: string) => ({ ok: false as const, status, error });

export async function loadMyLabSite(viewer: JourneyViewer, journeyId: string, moduleId: string): Promise<LabSite | null> {
  const row = await prisma.onboardingLabSite.findUnique({
    where: { journeyId_moduleId_userId: { journeyId, moduleId, userId: viewer.id } },
    select: { id: true, files: true },
  });
  return row ? { id: row.id, files: row.files as LabFiles } : null;
}

async function hasCodeLab(viewer: JourneyViewer, journeyId: string, moduleId: string): Promise<boolean> {
  const row = await prisma.onboardingJourney.findUnique({
    where: { id: journeyId },
    select: {
      published: true,
      progress: { where: { userId: viewer.id }, select: { version: { select: { content: true } } } },
    },
  });
  const content = row?.progress[0]?.version?.content ?? row?.published;
  return Boolean(content && getModule(content as unknown as JourneyContent, moduleId)?.lab);
}

export async function saveMyLabSite(
  viewer: JourneyViewer,
  journeyId: string,
  moduleId: string,
  files: LabFiles,
): Promise<JourneyResult<{ siteId: string }>> {
  if (!(await hasCodeLab(viewer, journeyId, moduleId))) return fail(404, "Lab not found.");
  const size = Object.entries(files).reduce((n, [path, text]) => n + path.length + text.length, 0);
  if (size > MAX_SITE_CHARS) return fail(413, "Your files are too big to save. Remove some code and try again.");
  const json = files as Prisma.InputJsonObject;
  const row = await prisma.onboardingLabSite.upsert({
    where: { journeyId_moduleId_userId: { journeyId, moduleId, userId: viewer.id } },
    create: { journeyId, moduleId, userId: viewer.id, files: json },
    update: { files: json },
    select: { id: true },
  });
  return { ok: true, siteId: row.id };
}

/** One HTML page of the viewer's own site, or null when it isn't theirs or has no such page. */
export async function renderLabSitePage(userId: string, siteId: string, path: string): Promise<string | null> {
  const row = await prisma.onboardingLabSite.findFirst({ where: { id: siteId, userId }, select: { files: true } });
  if (!row) return null;
  const files = row.files as LabFiles;
  const entry = path || ENTRY_FILE;
  if (path && !(/\.html?$/i.test(entry) && Object.hasOwn(files, entry))) return null;
  return buildLabDocument(files, { runId: 0, mode: "site", entry });
}
