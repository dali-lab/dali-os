import { Prisma, prisma } from "~/lib/db.server";
import { easternToday } from "~/lib/lab-weeks.shared";
import { resolvePhotoUrl } from "~/lib/photo";
import { blocksToPlainText } from "~/components/doc/schema/configs";
import { emit, memberActor, withEvents, type EventTx } from "~/lib/events/emit.server";
import { personName } from "~/lib/core-members.server";
import { isGroupArchived, loadGroupArchiveContext } from "~/lib/groups.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { TaskCreateError, createTask } from "~/projects/lib/task-create.server";
import {
  isValidDueOn,
  isValidWeek,
  MILESTONE_WEEKS,
  weekOf,
  type MeetingNoteLink,
  weekRange,
  renumber,
  reorder,
  previousTerm,
  MAX_CHECKLIST_ITEMS,
  MAX_CHECKLIST_TITLE,
  goesToProjects,
  type MilestoneItem,
  type MilestoneKind,
  type ProjectChecklistItem,
} from "~/core/lib/milestones";

export class MilestoneError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 = 400,
  ) {
    super(message);
    this.name = "MilestoneError";
  }
}

type Actor = { userId: string; request?: Request };

const CHECKLIST_ORDER: Prisma.CoreMilestoneChecklistItemOrderByWithRelationInput[] = [
  { position: "asc" },
  { createdAt: "asc" },
];

const OWNER_SELECT = {
  owners: {
    select: { user: { select: { id: true, firstName: true, lastName: true, daliEmail: true } } },
  },
  groups: { select: { group: { select: { id: true, name: true } } } },
  projects: { select: { project: { select: { id: true, name: true } } } },
  checklist: {
    orderBy: CHECKLIST_ORDER,
    select: { id: true, title: true, doneAt: true, checks: { select: { projectId: true } } },
  },
} as const;

type Row = {
  id: string;
  week: number;
  kind: MilestoneKind;
  title: string;
  notes: string | null;
  notesDoc: unknown;
  dueOn: Date | null;
  position: number;
  showOnProjects: boolean;
  owners: { user: { id: string; firstName: string | null; lastName: string | null; daliEmail: string | null } }[];
  groups?: { group: { id: string; name: string } }[];
  projects?: { project: { id: string; name: string } }[];
  checklist?: { id: string; title: string; doneAt?: Date | null; checks?: { projectId: string }[] }[];
};

function toItem(r: Row): MilestoneItem {
  return {
    id: r.id,
    week: r.week,
    kind: r.kind,
    title: r.title,
    notes: r.notes,
    position: r.position,
    showOnProjects: r.showOnProjects,
    owners: r.owners.map((o) => ({ id: o.user.id, name: personName(o.user) })),
    groups: (r.groups ?? []).map((g) => g.group).sort((a, b) => a.name.localeCompare(b.name)),
    projects: (r.projects ?? []).map((p) => p.project).sort((a, b) => a.name.localeCompare(b.name)),
    dueOn: r.dueOn ? r.dueOn.toISOString().slice(0, 10) : null,
    notesDoc: Array.isArray(r.notesDoc) ? r.notesDoc : null,
    checklist: (r.checklist ?? []).map((c) => ({
      id: c.id,
      title: c.title,
      done: Boolean(c.doneAt),
      checkedBy: (c.checks ?? []).map((k) => k.projectId),
    })),
  };
}

const ORDER = [{ position: "asc" }, { createdAt: "asc" }] as const;

async function listItems(termId: string): Promise<MilestoneItem[]> {
  const rows = await prisma.coreMilestone.findMany({
    where: { termId },
    orderBy: [{ week: "asc" }, ...ORDER],
    select: {
      id: true,
      week: true,
      kind: true,
      title: true,
      notes: true,
      notesDoc: true,
      dueOn: true,
      position: true,
      showOnProjects: true,
      ...OWNER_SELECT,
    },
  });
  return (rows as unknown as Row[]).map(toItem);
}

export async function findPreviousTerm(termId: string) {
  const term = await prisma.term.findUnique({
    where: { id: termId },
    select: { id: true, code: true, sortKey: true },
  });
  if (!term) return { term: null, previous: null };
  const earlier = await prisma.term.findMany({
    where: { sortKey: { lt: term.sortKey } },
    select: { id: true, code: true, sortKey: true },
  });
  return { term, previous: previousTerm(term, earlier) };
}

export async function getTermMilestones(termId: string) {
  const { previous } = await findPreviousTerm(termId);
  const [items, previousItems] = await Promise.all([
    listItems(termId),
    previous ? listItems(previous.id) : Promise.resolve([] as MilestoneItem[]),
  ]);
  return {
    items,
    previousTerm: previous ? { id: previous.id, code: previous.code } : null,
    previousTermItems: previousItems,
  };
}

export async function listShowOnProjectsMilestones(termId: string, projectId?: string) {
  const where = projectId
    ? { termId, OR: [{ showOnProjects: true }, { projects: { some: { projectId } } }] }
    : { termId, showOnProjects: true };
  const [term, rows] = await Promise.all([
    prisma.term.findUnique({ where: { id: termId }, select: { startDate: true, endDate: true } }),
    prisma.coreMilestone.findMany({
      where,
      orderBy: [{ week: "asc" }, ...ORDER],
      select: {
        id: true,
        week: true,
        kind: true,
        title: true,
        notes: true,
        dueOn: true,
        checklist: {
          orderBy: CHECKLIST_ORDER,
          select: { id: true, title: true, checks: { where: { projectId: projectId ?? "" }, select: { projectId: true } } },
        },
      },
    }),
  ]);
  if (!term) return [];
  const span = { startMs: term.startDate.getTime(), endMs: term.endDate.getTime() };
  return rows.map((r) => ({
    id: r.id,
    week: r.week,
    kind: r.kind,
    title: r.title,
    notes: r.notes,
    dueOn: r.dueOn ? r.dueOn.toISOString().slice(0, 10) : null,
    checklist: r.checklist.map((c): ProjectChecklistItem => ({ id: c.id, title: c.title, done: c.checks.length > 0 })),
    startsOn: new Date(weekRange(span, r.week).startMs),
    endsOn: new Date(weekRange(span, r.week).endMs),
  }));
}

/** Notes from Core meetings held during the term's lab weeks, oldest first. */
export async function listCoreMeetingNotes(span: { startMs: number; endMs: number }): Promise<MeetingNoteLink[]> {
  const from = weekRange(span, MILESTONE_WEEKS[0]).startMs;
  const to = weekRange(span, MILESTONE_WEEKS[MILESTONE_WEEKS.length - 1]).endMs + 2 * 86_400_000;
  const pages = await prisma.page.findMany({
    where: {
      archivedAt: null,
      meetingOccurrenceStart: { gte: new Date(from), lt: new Date(to) },
      meetingNote: { isCoreMeeting: true, status: { not: "Cancelled" } },
    },
    orderBy: { meetingOccurrenceStart: "asc" },
    take: 200,
    select: { id: true, title: true, meetingOccurrenceStart: true, meetingNote: { select: { title: true } } },
  });
  return pages.flatMap((p) => {
    const occurredMs = p.meetingOccurrenceStart!.getTime();
    const week = weekOf(span, easternToday(p.meetingOccurrenceStart!));
    if (week === null) return [];
    return [{ id: p.id, title: p.title, meetingTitle: p.meetingNote?.title ?? p.title, occurredMs, week }];
  });
}

export async function listCoreMembersForTerm(termId: string) {
  const rows = await prisma.coreAssignment.findMany({
    where: { termId },
    select: { userId: true, user: { select: { firstName: true, lastName: true, daliEmail: true, photoUrl: true } } },
    distinct: ["userId"],
  });
  const members = await Promise.all(
    rows.map(async (r) => ({ id: r.userId, name: personName(r.user), photoUrl: await resolvePhotoUrl(r.user.photoUrl) })),
  );
  return members.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listAudienceOptions(termId: string) {
  const [groupRows, archive, projectRows] = await Promise.all([
    prisma.groupDefinition.findMany({
      select: { id: true, name: true, archivedAt: true, boundTermIds: true, dynamicQuery: true },
      orderBy: { name: "asc" },
    }),
    loadGroupArchiveContext(),
    prisma.project.findMany({
      where: { projectTerms: { some: { termId } }, status: { not: "Archived" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const groups = groupRows
    .filter((g) => !g.dynamicQuery?.startsWith("project:") && !isGroupArchived(g, archive))
    .map((g) => ({ id: g.id, name: g.name }));
  return { groups, projects: projectRows };
}

async function assertGroups(groupIds: string[]): Promise<string[]> {
  const unique = [...new Set(groupIds)];
  if (unique.length === 0) return [];
  const rows = await prisma.groupDefinition.findMany({ where: { id: { in: unique } }, select: { id: true } });
  if (rows.length !== unique.length) throw new MilestoneError("Group not found");
  return unique;
}

async function assertProjects(termId: string, projectIds: string[], held: string[] = []): Promise<string[]> {
  const unique = [...new Set(projectIds)];
  const added = unique.filter((id) => !held.includes(id));
  if (added.length === 0) return unique;
  const rows = await prisma.project.findMany({
    where: { id: { in: added }, projectTerms: { some: { termId } } },
    select: { id: true },
  });
  if (rows.length !== added.length) throw new MilestoneError("Projects must run this term");
  return unique;
}

async function assertOwners(termId: string, ownerIds: string[], held: string[] = []): Promise<string[]> {
  const unique = [...new Set(ownerIds)];
  const added = unique.filter((id) => !held.includes(id));
  if (added.length === 0) return unique;
  const rows = await prisma.coreAssignment.findMany({
    where: { userId: { in: added }, termId },
    select: { userId: true },
    distinct: ["userId"],
  });
  if (rows.length !== added.length) throw new MilestoneError("Owners must be current Core members");
  return unique;
}

function cleanNotes(notes: string | null | undefined): string | null {
  const trimmed = notes?.trim();
  return trimmed ? trimmed : null;
}

export const MAX_NOTES_DOC_BYTES = 200_000;

type NotesInput = { notes?: string | null; notesDoc?: unknown[] | null };

function hasMedia(blocks: readonly unknown[]): boolean {
  return blocks.some((b) => {
    const block = b as { props?: { url?: unknown }; children?: unknown[] };
    return (typeof block.props?.url === "string" && block.props.url !== "") || hasMedia(block.children ?? []);
  });
}

function notesData(input: NotesInput): { notes?: string | null; notesDoc?: unknown } {
  if (input.notesDoc !== undefined) {
    const blocks = input.notesDoc;
    if (blocks !== null && JSON.stringify(blocks).length > MAX_NOTES_DOC_BYTES) {
      throw new MilestoneError("Notes are too long");
    }
    const text = cleanNotes(blocksToPlainText(blocks ?? []));
    return text || hasMedia(blocks ?? []) ? { notes: text, notesDoc: blocks as Prisma.InputJsonValue } : { notes: null, notesDoc: Prisma.DbNull };
  }
  if (input.notes !== undefined) return { notes: cleanNotes(input.notes), notesDoc: Prisma.DbNull };
  return {};
}

function dueOnData(dueOn: string | null | undefined): { dueOn?: Date | null } {
  if (dueOn === undefined) return {};
  if (dueOn === null || dueOn === "") return { dueOn: null };
  if (!isValidDueOn(dueOn)) throw new MilestoneError("Deadline must be a date like 2026-12-18");
  return { dueOn: new Date(`${dueOn}T00:00:00Z`) };
}

async function sectionIds(
  tx: Pick<typeof prisma, "coreMilestone">,
  termId: string,
  week: number,
  kind: MilestoneKind,
) {
  return tx.coreMilestone.findMany({
    where: { termId, week, kind },
    orderBy: [...ORDER],
    select: { id: true },
  });
}

async function writePositions(tx: Pick<typeof prisma, "coreMilestone">, ids: { id: string }[]) {
  for (const { id, position } of renumber(ids)) {
    await tx.coreMilestone.update({ where: { id }, data: { position } });
  }
}

export async function createMilestone(
  input: {
    termId: string;
    week: number;
    kind?: MilestoneKind;
    title: string;
    notes?: string | null;
    notesDoc?: unknown[] | null;
    dueOn?: string | null;
    ownerIds?: string[];
    groupIds?: string[];
    projectIds?: string[];
    showOnProjects?: boolean;
  },
  actor: Actor,
) {
  if (!isValidWeek(input.week)) throw new MilestoneError("Week must be between 0 and 10");
  const title = input.title.trim();
  if (!title) throw new MilestoneError("Title is required");
  const term = await prisma.term.findUnique({ where: { id: input.termId }, select: { id: true } });
  if (!term) throw new MilestoneError("Term not found", 404);
  const kind = input.kind ?? "Milestone";
  const ownerIds = await assertOwners(input.termId, input.ownerIds ?? []);
  const groupIds = await assertGroups(input.groupIds ?? []);
  const projectIds = input.showOnProjects ? [] : await assertProjects(input.termId, input.projectIds ?? []);
  const notes = notesData(input);
  const due = dueOnData(input.dueOn);
  const last = await prisma.coreMilestone.findFirst({
    where: { termId: input.termId, week: input.week, kind },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const created = await withEvents(async (tx) => {
    const row = await tx.coreMilestone.create({
      data: {
        termId: input.termId,
        week: input.week,
        kind,
        title,
        notes: notes.notes ?? null,
        ...(notes.notesDoc !== undefined && notes.notesDoc !== Prisma.DbNull ? { notesDoc: notes.notesDoc as Prisma.InputJsonValue } : {}),
        ...due,
        position: last ? last.position + 1 : 0,
        showOnProjects: input.showOnProjects ?? false,
        owners: { create: ownerIds.map((userId) => ({ userId })) },
        groups: { create: groupIds.map((groupId) => ({ groupId })) },
        projects: { create: projectIds.map((projectId) => ({ projectId })) },
      },
      select: {
        id: true,
        week: true,
        kind: true,
        title: true,
        notes: true,
        notesDoc: true,
        dueOn: true,
        position: true,
        showOnProjects: true,
        ...OWNER_SELECT,
      },
    });
    await emit(tx, {
      type: "core.milestone.created",
      entityId: row.id,
      actor: memberActor(actor.userId),
      data: { termId: input.termId, week: input.week, kind },
      request: actor.request,
    });
    return row;
  });
  return toItem(created as unknown as Row);
}

export async function updateMilestone(
  input: {
    id: string;
    title?: string;
    notes?: string | null;
    notesDoc?: unknown[] | null;
    dueOn?: string | null;
    ownerIds?: string[];
    groupIds?: string[];
    projectIds?: string[];
    kind?: MilestoneKind;
    showOnProjects?: boolean;
  },
  actor: Actor,
): Promise<{ deleted: true } | { deleted: false; item: MilestoneItem }> {
  const existing = await prisma.coreMilestone.findUnique({
    where: { id: input.id },
    select: {
      id: true,
      termId: true,
      week: true,
      kind: true,
      owners: { select: { userId: true } },
      projects: { select: { projectId: true } },
    },
  });
  if (!existing) throw new MilestoneError("Milestone not found", 404);

  if (input.title !== undefined && !input.title.trim()) {
    await deleteMilestone(input.id, actor);
    return { deleted: true };
  }

  const ownerIds = input.ownerIds
    ? await assertOwners(existing.termId, input.ownerIds, existing.owners.map((o) => o.userId))
    : null;
  const groupIds = input.groupIds ? await assertGroups(input.groupIds) : null;
  const projectIds =
    input.showOnProjects === true
      ? []
      : input.projectIds
        ? await assertProjects(existing.termId, input.projectIds, existing.projects.map((p) => p.projectId))
        : null;
  const notes = notesData(input);
  const due = dueOnData(input.dueOn);
  const kindChanged = input.kind !== undefined && input.kind !== existing.kind;

  const row = await withEvents(async (tx) => {
    const data: Record<string, unknown> = { ...notes, ...due };
    if (input.title !== undefined) data.title = input.title.trim();
    if (input.showOnProjects !== undefined) data.showOnProjects = input.showOnProjects;
    if (ownerIds) {
      await tx.coreMilestoneOwner.deleteMany({ where: { milestoneId: existing.id } });
      data.owners = { create: ownerIds.map((userId) => ({ userId })) };
    }
    if (groupIds) {
      await tx.coreMilestoneGroup.deleteMany({ where: { milestoneId: existing.id } });
      data.groups = { create: groupIds.map((groupId) => ({ groupId })) };
    }
    if (projectIds) {
      await tx.coreMilestoneProject.deleteMany({ where: { milestoneId: existing.id } });
      data.projects = { create: projectIds.map((projectId) => ({ projectId })) };
    }
    if (kindChanged) {
      const target = await sectionIds(tx, existing.termId, existing.week, input.kind!);
      data.kind = input.kind;
      data.position = target.length;
    }
    const updated = await tx.coreMilestone.update({
      where: { id: existing.id },
      data,
      select: {
        id: true,
        week: true,
        kind: true,
        title: true,
        notes: true,
        notesDoc: true,
        dueOn: true,
        position: true,
        showOnProjects: true,
        ...OWNER_SELECT,
      },
    });
    if (kindChanged) {
      await writePositions(tx, await sectionIds(tx, existing.termId, existing.week, existing.kind));
    }
    await emit(tx, {
      type: "core.milestone.updated",
      entityId: existing.id,
      actor: memberActor(actor.userId),
      data: { termId: existing.termId, fields: Object.keys(input).filter((k) => k !== "id") },
      request: actor.request,
    });
    return updated;
  });

  return { deleted: false, item: toItem(row as unknown as Row) };
}

export async function moveMilestone(
  input: { id: string; toWeek: number; toPosition?: number; termId?: string },
  actor: Actor,
) {
  if (!isValidWeek(input.toWeek)) throw new MilestoneError("Week must be between 0 and 10");
  const existing = await prisma.coreMilestone.findUnique({
    where: { id: input.id },
    select: { id: true, termId: true, week: true, kind: true },
  });
  if (!existing) throw new MilestoneError("Milestone not found", 404);
  if (input.termId && input.termId !== existing.termId) {
    throw new MilestoneError("A milestone can only move within its term");
  }

  await withEvents(async (tx) => {
    const sameWeek = input.toWeek === existing.week;
    const target = (await sectionIds(tx, existing.termId, input.toWeek, existing.kind)).filter(
      (i) => i.id !== existing.id,
    );
    const toIndex = input.toPosition ?? target.length;
    const withMoved = reorder([...target, { id: existing.id }], existing.id, toIndex);
    if (!sameWeek) {
      await tx.coreMilestone.update({ where: { id: existing.id }, data: { week: input.toWeek } });
    }
    await writePositions(tx, withMoved);
    if (!sameWeek) {
      await writePositions(tx, await sectionIds(tx, existing.termId, existing.week, existing.kind));
    }
    await emit(tx, {
      type: "core.milestone.moved",
      entityId: existing.id,
      actor: memberActor(actor.userId),
      data: { termId: existing.termId, fromWeek: existing.week, toWeek: input.toWeek },
      request: actor.request,
    });
  });

  return listItems(existing.termId);
}

function checklistTitle(raw: string): string {
  const title = raw.trim();
  if (!title) throw new MilestoneError("Checklist items need a name");
  if (title.length > MAX_CHECKLIST_TITLE) throw new MilestoneError("That checklist item is too long");
  return title;
}

async function emitChecklistChange(tx: EventTx, milestoneId: string, termId: string, actor: Actor) {
  await emit(tx, {
    type: "core.milestone.updated",
    entityId: milestoneId,
    actor: memberActor(actor.userId),
    data: { termId, fields: ["checklist"] },
    request: actor.request,
  });
}

export async function addChecklistItem(input: { id: string; title: string }, actor: Actor) {
  const title = checklistTitle(input.title);
  const milestone = await prisma.coreMilestone.findUnique({
    where: { id: input.id },
    select: { id: true, termId: true, _count: { select: { checklist: true } } },
  });
  if (!milestone) throw new MilestoneError("Milestone not found", 404);
  const count = milestone._count.checklist;
  if (count >= MAX_CHECKLIST_ITEMS) throw new MilestoneError(`A checklist holds up to ${MAX_CHECKLIST_ITEMS} items`);
  await withEvents(async (tx) => {
    await tx.coreMilestoneChecklistItem.create({ data: { milestoneId: milestone.id, title, position: count } });
    await emitChecklistChange(tx, milestone.id, milestone.termId, actor);
  });
}

async function findChecklistItem(itemId: string) {
  const item = await prisma.coreMilestoneChecklistItem.findUnique({
    where: { id: itemId },
    select: { id: true, milestone: { select: { id: true, termId: true } } },
  });
  if (!item) throw new MilestoneError("Checklist item not found", 404);
  return item;
}

export async function renameChecklistItem(input: { itemId: string; title: string }, actor: Actor) {
  const title = checklistTitle(input.title);
  const item = await findChecklistItem(input.itemId);
  await withEvents(async (tx) => {
    await tx.coreMilestoneChecklistItem.update({ where: { id: item.id }, data: { title } });
    await emitChecklistChange(tx, item.milestone.id, item.milestone.termId, actor);
  });
}

export async function removeChecklistItem(itemId: string, actor: Actor) {
  const item = await findChecklistItem(itemId);
  await withEvents(async (tx) => {
    await tx.coreMilestoneChecklistItem.delete({ where: { id: item.id } });
    await emitChecklistChange(tx, item.milestone.id, item.milestone.termId, actor);
  });
}

export async function clearChecklist(milestoneId: string, actor: Actor) {
  const milestone = await prisma.coreMilestone.findUnique({ where: { id: milestoneId }, select: { id: true, termId: true } });
  if (!milestone) throw new MilestoneError("Milestone not found", 404);
  await withEvents(async (tx) => {
    await tx.coreMilestoneChecklistItem.deleteMany({ where: { milestoneId } });
    await emitChecklistChange(tx, milestone.id, milestone.termId, actor);
  });
}

export async function setChecklistDone(input: { itemId: string; done: boolean }, actor: Actor) {
  const item = await prisma.coreMilestoneChecklistItem.findUnique({
    where: { id: input.itemId },
    select: {
      id: true,
      milestone: { select: { id: true, termId: true, showOnProjects: true, projects: { select: { projectId: true } } } },
    },
  });
  if (!item) throw new MilestoneError("Checklist item not found", 404);
  if (goesToProjects(item.milestone)) {
    throw new MilestoneError("Project teams tick this checklist on their timelines");
  }
  await withEvents(async (tx) => {
    await tx.coreMilestoneChecklistItem.update({ where: { id: item.id }, data: { doneAt: input.done ? new Date() : null } });
    await emitChecklistChange(tx, item.milestone.id, item.milestone.termId, actor);
  });
}

/** A project team ticks or unticks one item of a milestone shown on its timeline. */
export async function setChecklistCheck(input: { itemId: string; projectId: string; done: boolean }) {
  const item = await prisma.coreMilestoneChecklistItem.findUnique({
    where: { id: input.itemId },
    select: {
      id: true,
      milestone: {
        select: { showOnProjects: true, projects: { where: { projectId: input.projectId }, select: { projectId: true } } },
      },
    },
  });
  const shown = item && (item.milestone.showOnProjects || item.milestone.projects.length > 0);
  if (!shown) throw new MilestoneError("Checklist item not found", 404);
  const key = { itemId_projectId: { itemId: item.id, projectId: input.projectId } };
  if (input.done) {
    await prisma.coreMilestoneCheck.upsert({ where: key, create: { itemId: item.id, projectId: input.projectId }, update: {} });
  } else {
    await prisma.coreMilestoneCheck.deleteMany({ where: { itemId: item.id, projectId: input.projectId } });
  }
}

/** Copies an item for Core people onto the Core taskboard: title, notes, deadline and assignees. */
export async function addMilestoneToTaskboard(id: string, actor: Actor): Promise<{ taskId: string }> {
  const milestone = await prisma.coreMilestone.findUnique({
    where: { id },
    select: { title: true, notes: true, dueOn: true, owners: { select: { userId: true } } },
  });
  if (!milestone) throw new MilestoneError("Milestone not found", 404);
  if (milestone.owners.length === 0) throw new MilestoneError("Assign it to Core members first");
  const board = await getCoreBoardProject();
  try {
    const task = await createTask({
      projectId: board.id,
      actorId: actor.userId,
      title: milestone.title,
      description: milestone.notes?.trim() || null,
      dueAt: milestone.dueOn ?? null,
      assigneeUserIds: milestone.owners.map((o) => o.userId),
      offTeam: "skip",
      request: actor.request,
    });
    return { taskId: task.id };
  } catch (err) {
    if (err instanceof TaskCreateError) throw new MilestoneError(err.message, err.status === 404 ? 404 : 400);
    throw err;
  }
}

export async function deleteMilestone(id: string, actor: Actor) {
  const existing = await prisma.coreMilestone.findUnique({
    where: { id },
    select: { id: true, termId: true, week: true, kind: true },
  });
  if (!existing) throw new MilestoneError("Milestone not found", 404);
  await withEvents(async (tx) => {
    await tx.coreMilestone.delete({ where: { id } });
    await writePositions(tx, await sectionIds(tx, existing.termId, existing.week, existing.kind));
    await emit(tx, {
      type: "core.milestone.deleted",
      entityId: id,
      actor: memberActor(actor.userId),
      data: { termId: existing.termId, week: existing.week, kind: existing.kind },
      request: actor.request,
    });
  });
}

export async function fillTermFromPreviousTerm(termId: string, actor: Actor) {
  const { term, previous } = await findPreviousTerm(termId);
  if (!term) throw new MilestoneError("Term not found", 404);
  if (!previous) throw new MilestoneError("There is no earlier term to copy");

  const [source, current] = await Promise.all([
    prisma.coreMilestone.findMany({
      where: { termId: previous.id },
      orderBy: [{ week: "asc" }, ...ORDER],
      select: {
        week: true,
        kind: true,
        title: true,
        position: true,
        showOnProjects: true,
        owners: { select: { userId: true } },
        groups: { select: { groupId: true } },
        projects: { select: { projectId: true } },
      },
    }),
    prisma.coreMilestone.findMany({ where: { termId }, select: { week: true }, distinct: ["week"] }),
  ]);
  const taken = new Set(current.map((c) => c.week));
  const toCopy = source.filter((s) => !taken.has(s.week));
  if (toCopy.length === 0) return { copied: 0 };

  const coreIds = new Set(
    (
      await prisma.coreAssignment.findMany({
        where: { termId },
        select: { userId: true },
      })
    ).map((a) => a.userId),
  );
  const termProjectIds = new Set(
    (
      await prisma.project.findMany({ where: { projectTerms: { some: { termId } } }, select: { id: true } })
    ).map((p) => p.id),
  );
  const counters = new Map<string, number>();
  await withEvents(async (tx) => {
    for (const s of toCopy) {
      const key = `${s.week}:${s.kind}`;
      const position = counters.get(key) ?? 0;
      counters.set(key, position + 1);
      await tx.coreMilestone.create({
        data: {
          termId,
          week: s.week,
          kind: s.kind,
          title: s.title,
          position,
          showOnProjects: s.showOnProjects,
          owners: {
            create: s.owners.filter((o) => coreIds.has(o.userId)).map((o) => ({ userId: o.userId })),
          },
          groups: { create: s.groups.map((g) => ({ groupId: g.groupId })) },
          projects: {
            create: s.projects.filter((p) => termProjectIds.has(p.projectId)).map((p) => ({ projectId: p.projectId })),
          },
        },
      });
    }
    await emit(tx, {
      type: "core.milestone.term_filled",
      entityId: termId,
      actor: memberActor(actor.userId),
      data: { fromTermId: previous.id, copied: toCopy.length },
      request: actor.request,
    });
  });
  return { copied: toCopy.length };
}

export const fillTermFromLastYear = fillTermFromPreviousTerm;
