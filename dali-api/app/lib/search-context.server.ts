import { prisma } from "~/lib/db.server";
import { DRIVE_SPACES } from "~/drive/lib/drive-spaces";

export type PlaceRow = {
  workspaceType?: string | null;
  workspaceId?: string | null;
  parentPageId?: string | null;
  projectName?: string | null;
};

const spaceLabel = (key: string, fallback: string) => DRIVE_SPACES.find((s) => s.key === key)?.label ?? fallback;

const uniq = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((id): id is string => !!id))];

export const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ") || undefined;

export const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : undefined);

export const countLabel = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const responsesLabel = (n: number) => (n === 0 ? "No responses" : countLabel(n, "response", "responses"));

export async function pageLocations<R extends PlaceRow & { id: string }>(rows: R[]): Promise<Map<string, string>> {
  const parentIds = uniq(rows.map((r) => r.parentPageId));
  const projectIds = uniq(
    rows.filter((r) => r.workspaceType === "Project" && !r.projectName).map((r) => r.workspaceId),
  );
  const [parents, projects] = await Promise.all([
    parentIds.length
      ? prisma.page.findMany({ where: { id: { in: parentIds } }, select: { id: true, title: true, kind: true } })
      : [],
    projectIds.length
      ? prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } })
      : [],
  ]);
  const parentById = new Map(parents.map((p) => [p.id, p]));
  const projectNameById = new Map(projects.map((p) => [p.id, p.name]));

  const located = rows.map((r): [string, string] => {
    const parent = r.parentPageId ? parentById.get(r.parentPageId) : undefined;
    if (parent?.kind === "Notebook" && parent.title) return [r.id, parent.title];
    if (r.workspaceType === "Project") {
      return [r.id, r.projectName ?? (r.workspaceId ? projectNameById.get(r.workspaceId) : undefined) ?? "Project"];
    }
    const space =
      r.workspaceType === "Member"
        ? spaceLabel("mine", "My Drive")
        : r.workspaceType === "EducationOffering"
          ? spaceLabel("education", "Education")
          : r.workspaceType === "Core"
            ? spaceLabel("core", "Core")
            : spaceLabel("lab", "General");
    return [r.id, parent?.title ? `${space} › ${parent.title}` : space];
  });
  return new Map(located);
}

export async function formResponseCounts(formIds: string[]): Promise<Map<string, number>> {
  if (!formIds.length) return new Map();
  const groups = await prisma.formSubmission.groupBy({
    by: ["formId"],
    where: { formId: { in: formIds } },
    _count: { _all: true },
  });
  return new Map(groups.map((g) => [g.formId, g._count._all]));
}

export async function latestTermCodes(projectIds: string[]): Promise<Map<string, string>> {
  if (!projectIds.length) return new Map();
  const rows = await prisma.projectTerm.findMany({
    where: { projectId: { in: projectIds } },
    select: { projectId: true, term: { select: { code: true, sortKey: true } } },
  });
  const best = new Map<string, { code: string; sortKey: number }>();
  for (const r of rows) {
    const seen = best.get(r.projectId);
    if (!seen || r.term.sortKey > seen.sortKey) best.set(r.projectId, r.term);
  }
  return new Map([...best].map(([id, t]) => [id, t.code]));
}
