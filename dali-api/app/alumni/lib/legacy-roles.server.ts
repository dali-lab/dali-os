import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { BadRequestError } from "~/lib/http-error";
import { LEGACY_DOMAIN_ID } from "~/lib/prisma-shapes";
import { titleCase } from "~/alumni/lib/alumni-onboarding";
import type { RolesRound } from "~/alumni/lib/quest";

export type RoleOption = { id: string; label: string };
export type LegacyProject = { projectId: string; name: string; terms: string[] };

export type ProjectRoleRow = {
  projectId: string;
  name: string;
  terms: string[];
  domainId: string | null;
  role: string | null;
  editable: boolean;
};

export type RolesView = {
  options: RoleOption[];
  selected: string[];
  fixed: string[];
  coreLine: string | null;
  rows: ProjectRoleRow[];
};

const OPTION_TOKEN = "roleopt:";
const SET_TOKEN = "legacyrole:";
export const ROLES_ANSWERED = "roles";
export const HISTORY_REVIEWED = "history-reviewed";
export const roleSkipToken = (projectId: string) => `role:${projectId}`;

const roleSet = (projectId: string, domainId: string) => `${SET_TOKEN}${projectId}:${domainId}`;

function setRoles(tokens: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of tokens) {
    if (!t.startsWith(SET_TOKEN)) continue;
    const rest = t.slice(SET_TOKEN.length);
    const i = rest.indexOf(":");
    if (i > 0) out.set(rest.slice(0, i), rest.slice(i + 1));
  }
  return out;
}

export async function listRoleOptions(): Promise<RoleOption[]> {
  const rows = await prisma.domain.findMany({
    where: { active: true, isSystem: false, isInternProgram: false, id: { not: LEGACY_DOMAIN_ID } },
    orderBy: { displayName: "asc" },
    select: { id: true, displayName: true },
  });
  return rows.map((r) => ({ id: r.id, label: titleCase(r.displayName) }));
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

async function moveAssignments(
  db: Pick<EventTx, "projectAssignment">,
  userId: string,
  projectId: string,
  fromDomainId: string,
  toDomainId: string,
): Promise<number> {
  const rows = await db.projectAssignment.findMany({
    where: { userId, projectId, domainId: fromDomainId },
    select: { id: true, termId: true },
  });
  if (rows.length === 0) return 0;
  const taken = await db.projectAssignment.findMany({
    where: { userId, projectId, domainId: toDomainId, termId: { in: rows.map((r) => r.termId) } },
    select: { termId: true },
  });
  const takenTerms = new Set(taken.map((r) => r.termId));
  const duplicateIds = rows.filter((r) => takenTerms.has(r.termId)).map((r) => r.id);
  const moveIds = rows.filter((r) => !takenTerms.has(r.termId)).map((r) => r.id);
  if (duplicateIds.length > 0) await db.projectAssignment.deleteMany({ where: { id: { in: duplicateIds }, userId } });
  if (moveIds.length > 0) {
    await db.projectAssignment.updateMany({ where: { id: { in: moveIds }, userId }, data: { domainId: toDomainId } });
  }
  return moveIds.length + duplicateIds.length;
}

async function readTokens(db: Pick<EventTx, "user">, userId: string): Promise<string[]> {
  const row = await db.user.findUnique({ where: { id: userId }, select: { alumniConfirmedFields: true } });
  return row?.alumniConfirmedFields ?? [];
}

async function writeTokens(db: Pick<EventTx, "user">, userId: string, tokens: string[]) {
  await db.user.update({ where: { id: userId }, data: { alumniConfirmedFields: [...new Set(tokens)] } });
}

export async function setLegacyRole(userId: string, projectId: string, domainId: string, tx?: EventTx): Promise<void> {
  const domain = await prisma.domain.findFirst({
    where: { id: domainId, active: true, isSystem: false, isInternProgram: false },
    select: { id: true },
  });
  if (!domain || domain.id === LEGACY_DOMAIN_ID) throw new BadRequestError("Pick one of the listed roles.");

  await withEventsTx(tx, async (db) => {
    const tokens = await readTokens(db, userId);
    const previous = setRoles(tokens).get(projectId);
    const sources = [LEGACY_DOMAIN_ID, ...(previous && previous !== domainId ? [previous] : [])];
    let moved = 0;
    let found = false;
    for (const from of sources) {
      const count = await db.projectAssignment.count({ where: { userId, projectId, domainId: from } });
      if (count > 0) found = true;
      moved += await moveAssignments(db, userId, projectId, from, domainId);
    }
    if (!found && previous !== domainId) throw new BadRequestError("That project already has a role on record.");
    const next = tokens
      .filter((t) => !t.startsWith(`${SET_TOKEN}${projectId}:`))
      .concat(roleSet(projectId, domainId), tokens.includes(`${OPTION_TOKEN}${domainId}`) ? [] : [`${OPTION_TOKEN}${domainId}`]);
    await writeTokens(db, userId, next);
    await emit(db, {
      type: "alumni.legacy_role.set",
      entityId: userId,
      actor: memberActor(userId),
      data: { projectId, domainId, moved },
    });
  });
}

export async function unsetLegacyRole(userId: string, projectId: string, tx?: EventTx): Promise<void> {
  await withEventsTx(tx, async (db) => {
    const tokens = await readTokens(db, userId);
    const previous = setRoles(tokens).get(projectId);
    if (!previous) return;
    const moved = await moveAssignments(db, userId, projectId, previous, LEGACY_DOMAIN_ID);
    await writeTokens(
      db,
      userId,
      tokens.filter((t) => !t.startsWith(`${SET_TOKEN}${projectId}:`)),
    );
    await emit(db, {
      type: "alumni.legacy_role.set",
      entityId: userId,
      actor: memberActor(userId),
      data: { projectId, domainId: LEGACY_DOMAIN_ID, moved },
    });
  });
}

function coreTermLine(codes: { code: string; sortKey: number }[], all: { sortKey: number }[]): string | null {
  if (codes.length === 0) return null;
  const order = all.map((t) => t.sortKey).sort((a, b) => a - b);
  const positions = codes
    .map((c) => ({ ...c, index: order.indexOf(c.sortKey) }))
    .sort((a, b) => a.index - b.index);
  const runs: { code: string; sortKey: number; index: number }[][] = [];
  for (const p of positions) {
    const run = runs[runs.length - 1];
    if (run && p.index === run[run.length - 1].index + 1) run.push(p);
    else runs.push([p]);
  }
  return `Core, ${runs.map((r) => (r.length === 1 ? r[0].code : `${r[0].code} to ${r[r.length - 1].code}`)).join(", ")}`;
}

export async function loadRolesView(userId: string): Promise<RolesView> {
  const [options, assignments, coreRows, terms, user] = await Promise.all([
    listRoleOptions(),
    prisma.projectAssignment.findMany({
      where: { userId, project: { kind: "Standard" } },
      select: {
        domainId: true,
        project: { select: { id: true, name: true } },
        domain: { select: { displayName: true } },
        term: { select: { code: true, sortKey: true } },
      },
    }),
    prisma.coreAssignment.findMany({ where: { userId }, select: { term: { select: { code: true, sortKey: true } } } }),
    prisma.term.findMany({ select: { sortKey: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { alumniConfirmedFields: true } }),
  ]);
  const tokens = user?.alumniConfirmedFields ?? [];
  const alumSet = setRoles(tokens);
  const optionIds = new Set(options.map((o) => o.id));
  const fixed = new Set<string>();
  const byProject = new Map<string, ProjectRoleRow & { sortKey: number; labels: string[] }>();
  for (const a of assignments) {
    const isLegacy = a.domainId === LEGACY_DOMAIN_ID;
    const mine = alumSet.get(a.project.id) === a.domainId;
    if (!isLegacy && !mine && optionIds.has(a.domainId)) fixed.add(a.domainId);
    const row = byProject.get(a.project.id) ?? {
      projectId: a.project.id,
      name: a.project.name,
      terms: [],
      domainId: null,
      role: null,
      editable: false,
      sortKey: a.term.sortKey,
      labels: [],
    };
    if (!row.terms.includes(a.term.code)) row.terms.push(a.term.code);
    row.sortKey = Math.min(row.sortKey, a.term.sortKey);
    if (isLegacy || mine) row.editable = true;
    if (mine) row.domainId = a.domainId;
    if (!isLegacy) {
      const label = titleCase(a.domain.displayName);
      if (!row.labels.includes(label)) row.labels.push(label);
    }
    byProject.set(a.project.id, row);
  }
  const chosen = tokens.filter((t) => t.startsWith(OPTION_TOKEN)).map((t) => t.slice(OPTION_TOKEN.length));
  const selected = options.map((o) => o.id).filter((id) => fixed.has(id) || chosen.includes(id));
  const rows = [...byProject.values()]
    .sort((a, b) => a.sortKey - b.sortKey)
    .map(({ sortKey: _sortKey, labels, ...row }) => ({ ...row, role: labels.length > 0 ? labels.join(", then ") : null }));
  return {
    options,
    selected,
    fixed: [...fixed],
    coreLine: coreTermLine(
      coreRows.map((c) => c.term),
      terms,
    ),
    rows,
  };
}

export async function saveOverallRoles(userId: string, domainIds: string[], tx?: EventTx): Promise<RolesView> {
  const before = await loadRolesView(userId);
  const valid = new Set(before.options.map((o) => o.id));
  if (!domainIds.every((id) => valid.has(id))) throw new BadRequestError("Pick roles from the list.");
  const selected = [...new Set([...before.fixed, ...domainIds])];
  const removed = before.selected.filter((id) => !selected.includes(id));

  await withEventsTx(tx, async (db) => {
    const tokens = await readTokens(db, userId);
    const alumSet = setRoles(tokens);
    for (const [projectId, domainId] of alumSet) {
      if (removed.includes(domainId)) await unsetLegacyRole(userId, projectId, db);
    }
    const kept = (await readTokens(db, userId)).filter((t) => !t.startsWith(OPTION_TOKEN));
    await writeTokens(db, userId, [
      ...kept,
      ROLES_ANSWERED,
      ...selected.filter((id) => !before.fixed.includes(id)).map((id) => `${OPTION_TOKEN}${id}`),
    ]);
    if (selected.length === 1) {
      const legacy = await db.projectAssignment.findMany({
        where: { userId, domainId: LEGACY_DOMAIN_ID },
        select: { projectId: true },
        distinct: ["projectId"],
      });
      for (const { projectId } of legacy) await setLegacyRole(userId, projectId, selected[0], db);
    }
  });
  return loadRolesView(userId);
}

export async function skipRole(userId: string, projectId: string): Promise<boolean> {
  const avatar = await prisma.pixelAvatar.findUnique({ where: { userId }, select: { userId: true } });
  if (!avatar) return false;
  await prisma.pixelAvatar.updateMany({
    where: { userId, NOT: { skippedFields: { has: roleSkipToken(projectId) } } },
    data: { skippedFields: { push: roleSkipToken(projectId) } },
  });
  return true;
}

export async function loadRolesRound(
  userId: string,
  state: { tokens: readonly string[]; skipped: readonly string[] },
): Promise<RolesRound | null> {
  if (state.tokens.includes("history") || !state.tokens.includes(HISTORY_REVIEWED)) return null;
  const [view, legacy] = await Promise.all([loadRolesView(userId), listLegacyProjects(userId)]);
  const core = view.coreLine !== null;
  if (legacy.length === 0) return null;
  if (!state.tokens.includes(ROLES_ANSWERED)) {
    return { phase: "overall", options: view.options, selected: view.selected, fixed: view.fixed, core, projects: legacy };
  }
  const remaining = legacy.filter((p) => !state.skipped.includes(roleSkipToken(p.projectId)));
  if (remaining.length === 0) return null;
  const done = view.rows.filter((r) => r.domainId !== null).length;
  const picked = new Set(view.selected);
  return {
    phase: "project",
    options: view.options.filter((o) => picked.has(o.id)),
    allOptions: view.options,
    selected: view.selected,
    core,
    projects: remaining,
    total: legacy.length + done,
  };
}
