import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { createTask, TaskCreateError } from "~/projects/lib/task-create.server";
import { getAlumniOutreachProject } from "./outreach-board.server";
import { outreachTitle } from "./outreach-model";

export const INITIATIVE_TITLE_MAX = 120;
export const ROLE_TITLE_MAX = 80;
export const ROLE_SLOTS_MAX = 500;
export const ROLES_MAX = 30;
export const ADD_ALUMS_MAX = 500;

export class InitiativeError extends Error {
  constructor(
    message: string,
    public status: 400 | 404,
  ) {
    super(message);
    this.name = "InitiativeError";
  }
}

export type RoleInput = { id?: string; title: string; slots: number | null };

export type InitiativeInput = {
  id?: string;
  title: string;
  startsAt: Date | null;
  endsAt: Date | null;
  ownerId: string | null;
  communityEventId: string | null;
  scheduledMeetingId: string | null;
  roles: RoleInput[];
};

function optionalDate(raw: unknown, label: string): Date | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) throw new InitiativeError(`Invalid ${label}`, 400);
  return d;
}

function optionalId(raw: unknown): string | null {
  return typeof raw === "string" && raw ? raw : null;
}

export function parseInitiativeInput(raw: unknown): InitiativeInput {
  if (!raw || typeof raw !== "object") throw new InitiativeError("Invalid initiative", 400);
  const o = raw as Record<string, unknown>;
  const title = typeof o.title === "string" ? o.title.trim() : "";
  if (!title || title.length > INITIATIVE_TITLE_MAX) throw new InitiativeError("Name the initiative", 400);
  const startsAt = optionalDate(o.startsAt, "start date");
  const endsAt = optionalDate(o.endsAt, "end date");
  if (startsAt && endsAt && endsAt < startsAt) throw new InitiativeError("The end date is before the start date", 400);
  const communityEventId = optionalId(o.communityEventId);
  const scheduledMeetingId = optionalId(o.scheduledMeetingId);
  if (communityEventId && scheduledMeetingId) throw new InitiativeError("Link an event or a meeting, not both", 400);
  const rolesRaw = Array.isArray(o.roles) ? o.roles : [];
  if (rolesRaw.length > ROLES_MAX) throw new InitiativeError(`Add at most ${ROLES_MAX} roles`, 400);
  const roles = rolesRaw.map((r): RoleInput => {
    const ro = (r ?? {}) as Record<string, unknown>;
    const roleTitle = typeof ro.title === "string" ? ro.title.trim() : "";
    if (!roleTitle || roleTitle.length > ROLE_TITLE_MAX) throw new InitiativeError("Name every role", 400);
    const slots = ro.slots === null || ro.slots === undefined || ro.slots === "" ? null : Number(ro.slots);
    if (slots !== null && (!Number.isInteger(slots) || slots < 1 || slots > ROLE_SLOTS_MAX)) {
      throw new InitiativeError("Slots must be a whole number of at least 1", 400);
    }
    return { id: optionalId(ro.id) ?? undefined, title: roleTitle, slots };
  });
  return {
    id: optionalId(o.id) ?? undefined,
    title,
    startsAt,
    endsAt,
    ownerId: optionalId(o.ownerId),
    communityEventId,
    scheduledMeetingId,
    roles,
  };
}

async function syncCardTitles(storyId: string, roleTitle: string): Promise<void> {
  const cards = await prisma.task.findMany({
    where: { storyId, alumId: { not: null } },
    select: { id: true, alum: { select: { firstName: true, lastName: true } } },
  });
  for (const c of cards) {
    if (c.alum) await prisma.task.update({ where: { id: c.id }, data: { title: outreachTitle(fullName(c.alum), roleTitle) } });
  }
}

export async function saveInitiative(input: InitiativeInput): Promise<{ id: string }> {
  const project = await getAlumniOutreachProject();
  if (input.ownerId && !(await prisma.user.findUnique({ where: { id: input.ownerId }, select: { id: true } }))) {
    throw new InitiativeError("Owner not found", 400);
  }
  if (input.communityEventId && !(await prisma.communityEvent.findUnique({ where: { id: input.communityEventId }, select: { id: true } }))) {
    throw new InitiativeError("Event not found", 400);
  }
  if (input.scheduledMeetingId && !(await prisma.scheduledMeeting.findUnique({ where: { id: input.scheduledMeetingId }, select: { id: true } }))) {
    throw new InitiativeError("Meeting not found", 400);
  }
  const fields = {
    title: input.title,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    ownerId: input.ownerId,
    communityEventId: input.communityEventId,
    scheduledMeetingId: input.scheduledMeetingId,
  };

  if (!input.id) {
    const last = await prisma.epic.findFirst({ where: { projectId: project.id }, orderBy: { position: "desc" }, select: { position: true } });
    const epic = await prisma.epic.create({
      data: {
        ...fields,
        projectId: project.id,
        position: (last?.position ?? -1) + 1,
        stories: { create: input.roles.map((r, i) => ({ title: r.title, slots: r.slots, position: i })) },
      },
      select: { id: true },
    });
    return epic;
  }

  const epic = await prisma.epic.findUnique({
    where: { id: input.id },
    select: {
      id: true,
      projectId: true,
      stories: { select: { id: true, title: true, archivedAt: true, _count: { select: { tasks: true } } } },
    },
  });
  if (!epic || epic.projectId !== project.id) throw new InitiativeError("Initiative not found", 404);
  await prisma.epic.update({ where: { id: epic.id }, data: fields });

  const existing = new Map(epic.stories.map((s) => [s.id, s]));
  const keep = new Set<string>();
  for (const [i, r] of input.roles.entries()) {
    const current = r.id ? existing.get(r.id) : undefined;
    if (r.id && !current) throw new InitiativeError("Role not found", 404);
    if (current) {
      keep.add(current.id);
      await prisma.userStory.update({ where: { id: current.id }, data: { title: r.title, slots: r.slots, position: i } });
      if (current.title !== r.title) await syncCardTitles(current.id, r.title);
    } else {
      await prisma.userStory.create({ data: { epicId: epic.id, title: r.title, slots: r.slots, position: i } });
    }
  }
  const dropped = epic.stories.filter((s) => !keep.has(s.id) && !s.archivedAt && s._count.tasks === 0).map((s) => s.id);
  if (dropped.length > 0) await prisma.userStory.deleteMany({ where: { id: { in: dropped } } });
  return { id: epic.id };
}

export type AddAlumsResult = { created: number; skipped: number; failed: number; taskIds: string[] };

export async function addAlumsToRole(args: {
  alumIds: string[];
  storyId: string;
  actorId: string;
  ownerId?: string | null;
  request?: Request;
}): Promise<AddAlumsResult> {
  const alumIds = [...new Set(args.alumIds)];
  if (alumIds.length === 0 || alumIds.length > ADD_ALUMS_MAX) throw new InitiativeError("Choose at least one alum", 400);
  const project = await getAlumniOutreachProject();
  const story = await prisma.userStory.findUnique({
    where: { id: args.storyId },
    select: { id: true, archivedAt: true, epic: { select: { projectId: true, archivedAt: true } } },
  });
  if (!story || story.epic.projectId !== project.id) throw new InitiativeError("Role not found", 404);
  if (story.archivedAt || story.epic.archivedAt) throw new InitiativeError("This role is archived", 400);

  const open = await prisma.task.findMany({
    where: { storyId: story.id, alumId: { in: alumIds }, archivedAt: null, status: { not: "Cancelled" } },
    select: { alumId: true },
  });
  const taken = new Set(open.map((t) => t.alumId));
  const fresh = alumIds.filter((id) => !taken.has(id));
  const owner = args.ownerId === undefined ? args.actorId : args.ownerId;

  const taskIds: string[] = [];
  let failed = 0;
  let raced = 0;
  for (const alumId of fresh) {
    try {
      const task = await createTask({
        projectId: project.id,
        actorId: args.actorId,
        title: "",
        status: "Todo",
        storyId: story.id,
        alumId,
        assigneeUserIds: owner ? [owner] : [],
        offTeam: "skip",
        request: args.request,
      });
      taskIds.push(task.id);
    } catch (err) {
      if (err instanceof TaskCreateError && err.message.includes("already has an open card")) raced += 1;
      else failed += 1;
    }
  }
  return { created: taskIds.length, skipped: taken.size + raced, failed, taskIds };
}
