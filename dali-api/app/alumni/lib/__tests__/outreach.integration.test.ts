import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { getAlumniOutreachProject } from "../outreach-board.server";
import { archiveIdleTasks, archiveOutreachAfterInitiativeEnd } from "~/jobs/task-auto-archive.server";
import { makeMeeting, makeUser } from "~/lib/__tests__/integration-fixtures.calendar";

const DAY = 86_400_000;
const NOW = new Date("2026-12-20T12:00:00Z");

async function board() {
  return prisma.project.create({ data: { name: "Alumni outreach", kind: "AlumniOutreach", sprintAnchor: "None" } });
}

async function role(projectId: string, over: { endsAt?: Date | null; communityEventId?: string | null } = {}) {
  const epic = await prisma.epic.create({
    data: { projectId, title: "Meetup", endsAt: over.endsAt ?? null, communityEventId: over.communityEventId ?? null },
  });
  const story = await prisma.userStory.create({ data: { epicId: epic.id, title: "Venue scout", slots: 2 } });
  return { epic, story };
}

async function card(args: { projectId: string; epicId: string; storyId: string; alumId: string; createdById: string; status?: "Todo" | "Done" | "Cancelled"; archivedAt?: Date | null }) {
  return prisma.task.create({
    data: {
      projectId: args.projectId,
      epicId: args.epicId,
      storyId: args.storyId,
      alumId: args.alumId,
      createdById: args.createdById,
      title: "Ada Lovelace · Venue scout",
      status: args.status ?? "Todo",
      archivedAt: args.archivedAt ?? null,
    },
  });
}

describe("Project_one_alumni_board", () => {
  it("allows only one AlumniOutreach project", async () => {
    await board();
    await expect(board()).rejects.toMatchObject({ code: "P2002" });
  });

  it("does not collide with the Core board or standard projects", async () => {
    await board();
    await prisma.project.create({ data: { name: "Core", kind: "CoreBoard" } });
    await prisma.project.create({ data: { name: "A" } });
    await prisma.project.create({ data: { name: "B" } });
    expect(await prisma.project.count({ where: { kind: "AlumniOutreach" } })).toBe(1);
  });

  it("getAlumniOutreachProject creates once and returns the same row, even concurrently", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => getAlumniOutreachProject()));
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await prisma.project.count({ where: { kind: "AlumniOutreach" } })).toBe(1);
  });

  it("is left out of project list reads, but reachable by id and explicit kind", async () => {
    const outreach = await board();
    const std = await prisma.project.create({ data: { name: "Standard one" } });
    expect((await prisma.project.findMany()).map((p) => p.id)).toEqual([std.id]);
    expect((await prisma.project.findUnique({ where: { id: outreach.id } }))?.id).toBe(outreach.id);
    expect((await prisma.project.findMany({ where: { kind: "AlumniOutreach" } })).map((p) => p.id)).toEqual([outreach.id]);
  });
});

describe("one open card per alum per role", () => {
  async function setup() {
    const owner = await makeUser();
    const alum = await makeUser("Grace", "Hopper");
    const project = await board();
    const { epic, story } = await role(project.id);
    const base = { projectId: project.id, epicId: epic.id, storyId: story.id, alumId: alum.id, createdById: owner.id };
    return { owner, alum, project, epic, story, base };
  }

  it("rejects a second open card for the same alum and role", async () => {
    const { base } = await setup();
    await card(base);
    await expect(card(base)).rejects.toMatchObject({ code: "P2002" });
  });

  it("allows a new card once the earlier one is declined", async () => {
    const { base } = await setup();
    const first = await card(base);
    await prisma.task.update({ where: { id: first.id }, data: { status: "Cancelled" } });
    await expect(card(base)).resolves.toBeTruthy();
  });

  it("allows a new card once the earlier one is archived", async () => {
    const { base } = await setup();
    await card({ ...base, status: "Done", archivedAt: new Date() });
    await expect(card(base)).resolves.toBeTruthy();
  });

  it("allows the same alum on a different role, and a different alum on the same role", async () => {
    const { base, epic, project, owner } = await setup();
    await card(base);
    const other = await prisma.userStory.create({ data: { epicId: epic.id, title: "Panelist" } });
    await expect(card({ ...base, storyId: other.id })).resolves.toBeTruthy();
    const second = await makeUser("Alan", "Turing");
    await expect(card({ ...base, alumId: second.id })).resolves.toBeTruthy();
    expect(project.id).toBe(base.projectId);
    expect(owner.id).toBe(base.createdById);
  });

  it("does not constrain tasks without an alum", async () => {
    const { base } = await setup();
    const plain = { projectId: base.projectId, storyId: base.storyId, createdById: base.createdById, title: "Plain" };
    await prisma.task.create({ data: plain });
    await expect(prisma.task.create({ data: plain })).resolves.toBeTruthy();
  });

  it("keeps the card but clears alumId when the account is deleted", async () => {
    const { base, alum } = await setup();
    const kept = await card(base);
    await prisma.user.delete({ where: { id: alum.id } });
    expect((await prisma.task.findUnique({ where: { id: kept.id } }))?.alumId).toBeNull();
  });

  it("writes status change rows for status changes on this board", async () => {
    const { base } = await setup();
    const kept = await card(base);
    await prisma.task.update({ where: { id: kept.id }, data: { status: "InProgress" } });
    await prisma.task.update({ where: { id: kept.id }, data: { status: "Done" } });
    const changes = await prisma.taskStatusChange.findMany({ where: { taskId: kept.id }, orderBy: { changedAt: "asc" } });
    expect(changes.map((c) => [c.fromStatus, c.toStatus, c.projectId])).toEqual([
      ["Todo", "InProgress", base.projectId],
      ["InProgress", "Done", base.projectId],
    ]);
  });
});

describe("outreach auto-archive", () => {
  async function ended(daysAgo: number | null, status: "Done" | "Cancelled" = "Done") {
    const owner = await makeUser();
    const alum = await makeUser("Grace", "Hopper");
    const project = await board();
    const { epic, story } = await role(project.id, { endsAt: daysAgo === null ? null : new Date(NOW.getTime() - daysAgo * DAY) });
    const t = await card({ projectId: project.id, epicId: epic.id, storyId: story.id, alumId: alum.id, createdById: owner.id, status });
    await prisma.task.update({ where: { id: t.id }, data: { completedAt: new Date(NOW.getTime() - 60 * DAY) } });
    return t.id;
  }
  const archived = async (id: string) => (await prisma.task.findUnique({ where: { id } }))?.archivedAt;

  it("the idle sweep leaves this board's old Done and Cancelled cards alone", async () => {
    const id = await ended(null);
    await archiveIdleTasks({ now: NOW, archiveAfterDays: 7 });
    expect(await archived(id)).toBeNull();
  });

  it("archives terminal cards only after the initiative ended and 14 days passed", async () => {
    const old = await ended(20);
    expect((await archiveOutreachAfterInitiativeEnd(NOW)).archived).toBe(1);
    expect(await archived(old)).not.toBeNull();
  });

  it("keeps cards for an initiative that ended less than 14 days ago", async () => {
    const recent = await ended(10);
    expect((await archiveOutreachAfterInitiativeEnd(NOW)).archived).toBe(0);
    expect(await archived(recent)).toBeNull();
  });

  it("never archives cards of an initiative with no end date and no link", async () => {
    const open = await ended(null, "Cancelled");
    expect((await archiveOutreachAfterInitiativeEnd(NOW)).archived).toBe(0);
    expect(await archived(open)).toBeNull();
  });
});

describe("initiative links", () => {
  it("clears the epic's link when its community event or meeting is deleted", async () => {
    const host = await makeUser();
    const project = await board();
    const event = await prisma.communityEvent.create({
      data: { hostId: host.id, title: "Meetup", startsAt: NOW, endsAt: new Date(NOW.getTime() + DAY) },
    });
    const meeting = await makeMeeting(host.id);
    const byEvent = await prisma.epic.create({ data: { projectId: project.id, title: "A", communityEventId: event.id } });
    const byMeeting = await prisma.epic.create({ data: { projectId: project.id, title: "B", scheduledMeetingId: meeting.id } });
    await prisma.communityEvent.delete({ where: { id: event.id } });
    await prisma.scheduledMeeting.delete({ where: { id: meeting.id } });
    expect((await prisma.epic.findUnique({ where: { id: byEvent.id } }))?.communityEventId).toBeNull();
    expect((await prisma.epic.findUnique({ where: { id: byMeeting.id } }))?.scheduledMeetingId).toBeNull();
  });

  it("clears the owner when the account is deleted", async () => {
    const owner = await makeUser();
    const project = await board();
    const epic = await prisma.epic.create({ data: { projectId: project.id, title: "A", ownerId: owner.id } });
    await prisma.user.delete({ where: { id: owner.id } });
    expect((await prisma.epic.findUnique({ where: { id: epic.id } }))?.ownerId).toBeNull();
  });
});

describe("merge-duplicate-users", () => {
  it("finds Task.alumId through the foreign key catalog it re-points from", async () => {
    const rows = await prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT tc.table_name, kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name = ccu.constraint_name AND tc.table_schema = ccu.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public' AND ccu.table_name = 'User' AND ccu.column_name = 'id'
    `;
    expect(rows).toContainEqual({ table_name: "Task", column_name: "alumId" });
    expect(rows).toContainEqual({ table_name: "Epic", column_name: "ownerId" });
  });
});
