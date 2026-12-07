import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { BadRequestError } from "~/lib/http-error";
import { LEGACY_DOMAIN_ID } from "~/lib/prisma-shapes";

export type RoleOption = { id: string; label: string };
export type LegacyProject = { projectId: string; name: string; terms: string[] };

export async function listRoleOptions(): Promise<RoleOption[]> {
  const rows = await prisma.domain.findMany({
    where: { active: true, isSystem: false, isInternProgram: false, id: { not: LEGACY_DOMAIN_ID } },
    orderBy: { displayName: "asc" },
    select: { id: true, displayName: true },
  });
  return rows.map((r) => ({ id: r.id, label: r.displayName }));
}

export async function listLegacyProjects(userId: string): Promise<LegacyProject[]> {
  const rows = await prisma.projectAssignment.findMany({
    where: { userId, domainId: LEGACY_DOMAIN_ID },
    select: {
      project: { select: { id: true, name: true } },
      term: { select: { code: true, sortKey: true } },
    },
    orderBy: { term: { sortKey: "asc" } },
  });
  const byProject = new Map<string, LegacyProject>();
  for (const row of rows) {
    const entry = byProject.get(row.project.id) ?? { projectId: row.project.id, name: row.project.name, terms: [] };
    if (!entry.terms.includes(row.term.code)) entry.terms.push(row.term.code);
    byProject.set(row.project.id, entry);
  }
  return [...byProject.values()];
}

export async function setLegacyRole(userId: string, projectId: string, domainId: string, tx?: EventTx): Promise<void> {
  const domain = await prisma.domain.findFirst({
    where: { id: domainId, active: true, isSystem: false, isInternProgram: false },
    select: { id: true },
  });
  if (!domain || domain.id === LEGACY_DOMAIN_ID) throw new BadRequestError("Pick one of the listed roles.");

  await withEventsTx(tx, async (db) => {
    const legacy = await db.projectAssignment.findMany({
      where: { userId, projectId, domainId: LEGACY_DOMAIN_ID },
      select: { id: true, termId: true },
    });
    if (legacy.length === 0) throw new BadRequestError("That project already has a role on record.");
    const taken = await db.projectAssignment.findMany({
      where: { userId, projectId, domainId, termId: { in: legacy.map((r) => r.termId) } },
      select: { termId: true },
    });
    const takenTerms = new Set(taken.map((r) => r.termId));
    const duplicateIds = legacy.filter((r) => takenTerms.has(r.termId)).map((r) => r.id);
    const moveIds = legacy.filter((r) => !takenTerms.has(r.termId)).map((r) => r.id);
    if (duplicateIds.length > 0) await db.projectAssignment.deleteMany({ where: { id: { in: duplicateIds }, userId } });
    if (moveIds.length > 0) {
      await db.projectAssignment.updateMany({ where: { id: { in: moveIds }, userId }, data: { domainId } });
    }
    await emit(db, {
      type: "alumni.legacy_role.set",
      entityId: userId,
      actor: memberActor(userId),
      data: { projectId, domainId, moved: moveIds.length },
    });
  });
}
