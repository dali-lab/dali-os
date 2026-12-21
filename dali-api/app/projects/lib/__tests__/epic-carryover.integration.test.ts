import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireProjectEditAccess: vi.fn(async () => ({ ok: true, auth: { user: { sub: "actor" } } })),
}));

import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { applyCarryover, CarryoverSelectionError, listCarryover } from "../epic-carryover.server";
import { action, loader } from "../../routes/api.projects.$id.epics.carryover";

const NOW = new Date("2026-04-08T16:00:00.000Z");
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

async function seed() {
  await prisma.term.createMany({
    data: [
      { code: "25S", year: 2025, season: "S", sortKey: 20252, startDate: day("2025-03-31"), endDate: day("2025-06-06") },
      { code: "25F", year: 2025, season: "F", sortKey: 20254, startDate: day("2025-09-15"), endDate: day("2025-11-21") },
      { code: "26W", year: 2026, season: "W", sortKey: 20261, startDate: day("2026-01-05"), endDate: day("2026-03-13") },
      { code: "26S", year: 2026, season: "S", sortKey: 20262, startDate: day("2026-03-30"), endDate: day("2026-06-05") },
    ],
  });
  const ada = await makeUser();
  const project = await makeProject();
  let position = 0;
  const epic = (title: string, startsAt: string | null, endsAt: string | null, extra: Record<string, unknown> = {}) =>
    prisma.epic.create({
      data: {
        projectId: project.id,
        title,
        position: position++,
        startsAt: startsAt ? day(startsAt) : null,
        endsAt: endsAt ? day(endsAt) : null,
        ...extra,
      },
    });
  const task = (epicId: string, status: string, extra: Record<string, unknown> = {}) =>
    prisma.task.create({
      data: { projectId: project.id, title: "t", epicId, status: status as never, createdById: ada.id, ...extra },
    });
  return { ada, project, epic, task };
}

describe("listCarryover", () => {
  it("lists unfinished epics from the latest earlier term that has epics, skipping empty terms", async () => {
    const { project, epic, task } = await seed();
    const open = await epic("Search", "2025-09-22", "2025-10-31");
    const done = await epic("Done by override", "2025-09-22", "2025-10-31", { statusOverride: "Done" });
    const rolledUp = await epic("Done by tasks", "2025-09-22", "2025-10-31");
    await task(rolledUp.id, "Done");
    await epic("Archived", "2025-09-22", "2025-10-31", { archivedAt: new Date() });
    await epic("Older", "2025-04-07", "2025-05-30");
    await epic("Undated", null, null);
    await epic("This term", "2026-04-06", "2026-05-01");

    const openStory = await prisma.userStory.create({ data: { epicId: open.id, title: "Open", position: 0 } });
    const doneStory = await prisma.userStory.create({ data: { epicId: open.id, title: "Done", position: 1 } });
    await prisma.userStory.create({
      data: { epicId: open.id, title: "Archived", position: 2, archivedAt: new Date() },
    });
    await task(open.id, "Todo", { storyId: openStory.id });
    await task(open.id, "Done", { storyId: doneStory.id });
    await task(open.id, "InProgress");
    await task(open.id, "Cancelled");
    await task(open.id, "Todo", { archivedAt: new Date() });

    const list = await listCarryover(project.id, NOW);
    expect(list).toEqual({
      sourceTerm: "25F",
      targetTerm: "26S",
      epics: [
        {
          id: open.id,
          title: "Search",
          startsAt: "2025-09-22T00:00:00.000Z",
          endsAt: "2025-10-31T00:00:00.000Z",
          startSprint: 2,
          endSprint: 7,
          openStories: 1,
          openTasks: 2,
        },
      ],
    });
    expect(list.epics.map((e) => e.id)).not.toContain(done.id);
  });

  it("numbers the span by the project's board sprints", async () => {
    const { project, epic } = await seed();
    await prisma.project.update({ where: { id: project.id }, data: { sprintAnchor: "Weekday", sprintWeekday: 4 } });
    await epic("Search", "2025-09-22", "2025-10-31");
    const [row] = (await listCarryover(project.id, NOW)).epics;
    expect(row).toMatchObject({ startSprint: 2, endSprint: 8 });
  });

  it("returns nothing when no earlier term has epics", async () => {
    const { project, epic } = await seed();
    await epic("This term", "2026-04-06", "2026-05-01");
    expect(await listCarryover(project.id, NOW)).toEqual({ sourceTerm: null, targetTerm: "26S", epics: [] });
  });
});

describe("applyCarryover", () => {
  it("moves chosen epics to the first sprint week keeping their length, shifts stories, leaves tasks alone", async () => {
    const { project, epic, task, ada } = await seed();
    const moving = await epic("Search", "2025-09-22", "2025-10-31");
    const dated = await prisma.userStory.create({
      data: { epicId: moving.id, title: "Dated", position: 0, startsAt: day("2025-09-29"), endsAt: day("2025-10-10") },
    });
    const undated = await prisma.userStory.create({ data: { epicId: moving.id, title: "Undated", position: 1 } });
    const t = await task(moving.id, "Todo", { startsAt: day("2025-09-29"), dueAt: day("2025-10-03") });

    expect(
      await applyCarryover({ projectId: project.id, epicIds: [moving.id], archiveRest: false, actorId: ada.id }, NOW),
    ).toEqual({ moved: 1, archived: 0 });

    const after = await prisma.epic.findUniqueOrThrow({ where: { id: moving.id } });
    expect(after.startsAt?.toISOString()).toBe("2026-03-30T00:00:00.000Z");
    expect(after.endsAt?.toISOString()).toBe("2026-05-08T00:00:00.000Z");
    expect(after.archivedAt).toBeNull();
    const story = await prisma.userStory.findUniqueOrThrow({ where: { id: dated.id } });
    expect(story.startsAt?.toISOString()).toBe("2026-04-06T00:00:00.000Z");
    expect(story.endsAt?.toISOString()).toBe("2026-04-17T00:00:00.000Z");
    const untouched = await prisma.userStory.findUniqueOrThrow({ where: { id: undated.id } });
    expect([untouched.startsAt, untouched.endsAt]).toEqual([null, null]);
    const taskAfter = await prisma.task.findUniqueOrThrow({ where: { id: t.id } });
    expect(taskAfter.startsAt?.toISOString()).toBe("2025-09-29T00:00:00.000Z");
    expect(taskAfter.dueAt?.toISOString()).toBe("2025-10-03T00:00:00.000Z");

    const epicEvent = await prisma.event.findFirst({ where: { type: "epic.updated", entityId: moving.id } });
    expect(epicEvent?.data).toMatchObject({ projectId: project.id, fields: ["startsAt", "endsAt"] });
    const storyEvents = await prisma.event.findMany({ where: { type: "story.updated" } });
    expect(storyEvents.map((e) => e.entityId)).toEqual([dated.id]);
  });

  it("archives the listed epics that were left unchecked when archiveRest is set", async () => {
    const { project, epic, ada } = await seed();
    const keep = await epic("Keep", "2025-09-22", "2025-10-31");
    const drop = await epic("Drop", "2025-10-06", "2025-11-14");
    const older = await epic("Older", "2025-04-07", "2025-05-30");

    expect(
      await applyCarryover({ projectId: project.id, epicIds: [keep.id], archiveRest: true, actorId: ada.id }, NOW),
    ).toEqual({ moved: 1, archived: 1 });

    const rows = await prisma.epic.findMany({ where: { projectId: project.id } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(keep.id)!.archivedAt).toBeNull();
    expect(byId.get(drop.id)!.archivedAt?.toISOString()).toBe(NOW.toISOString());
    expect(byId.get(drop.id)!.archivedById).toBe(ada.id);
    expect(byId.get(keep.id)!.archivedById).toBeNull();
    expect(byId.get(drop.id)!.endsAt?.toISOString()).toBe("2025-11-14T00:00:00.000Z");
    expect(byId.get(older.id)!.archivedAt).toBeNull();
    const archived = await prisma.event.findFirst({ where: { type: "epic.updated", entityId: drop.id } });
    expect(archived?.data).toMatchObject({ fields: ["archivedAt"] });
  });

  it("leaves unchecked epics alone without archiveRest", async () => {
    const { project, epic, ada } = await seed();
    const drop = await epic("Drop", "2025-10-06", "2025-11-14");
    expect(
      await applyCarryover({ projectId: project.id, epicIds: [], archiveRest: false, actorId: ada.id }, NOW),
    ).toEqual({ moved: 0, archived: 0 });
    expect((await prisma.epic.findUniqueOrThrow({ where: { id: drop.id } })).archivedAt).toBeNull();
  });

  it("rejects ids that are not in the carryover list and changes nothing", async () => {
    const { project, epic, ada } = await seed();
    const listed = await epic("Listed", "2025-09-22", "2025-10-31");
    const current = await epic("This term", "2026-04-06", "2026-05-01");
    await expect(
      applyCarryover(
        { projectId: project.id, epicIds: [listed.id, current.id], archiveRest: false, actorId: ada.id },
        NOW,
      ),
    ).rejects.toBeInstanceOf(CarryoverSelectionError);
    expect((await prisma.epic.findUniqueOrThrow({ where: { id: listed.id } })).startsAt?.toISOString()).toBe(
      "2025-09-22T00:00:00.000Z",
    );
  });
});

describe("carryover route", () => {
  it("refuses without edit access and leaves the epics as they were", async () => {
    const { project, epic } = await seed();
    const e = await epic("Search", "2025-09-22", "2025-10-31");
    const denied = new Response("no", { status: 403 });
    vi.mocked(requireProjectEditAccess).mockResolvedValueOnce({ ok: false, response: denied } as never);
    const request = new Request(`http://localhost/api/projects/${project.id}/epics/carryover`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ epicIds: [e.id], archiveRest: true }),
    });
    const res = (await action({ request, params: { id: project.id } } as never)) as Response;
    expect(res.status).toBe(403);
    expect((await prisma.epic.findUniqueOrThrow({ where: { id: e.id } })).startsAt?.toISOString()).toBe(
      "2025-09-22T00:00:00.000Z",
    );
  });

  it("reports 404 on a board without epic management", async () => {
    const { project } = await seed();
    await prisma.project.update({ where: { id: project.id }, data: { kind: "CoreBoard" } });
    const request = new Request(`http://localhost/api/projects/${project.id}/epics/carryover`);
    const res = (await loader({ request, params: { id: project.id } } as never)) as Response;
    expect(res.status).toBe(404);
  });
});

describe("carryover windows and dates", () => {
  const moveOne = async (projectId: string, epicId: string, actorId: string, now = NOW) =>
    applyCarryover({ projectId, epicIds: [epicId], archiveRest: false, actorId }, now);
  const iso = (d: Date | null) => d?.toISOString() ?? null;

  it("puts an end-only epic's end at the close of the first sprint", async () => {
    const { project, epic, ada } = await seed();
    const e = await epic("End only", null, "2025-10-31");
    await moveOne(project.id, e.id, ada.id);
    const after = await prisma.epic.findUniqueOrThrow({ where: { id: e.id } });
    expect([iso(after.startsAt), iso(after.endsAt)]).toEqual([null, "2026-04-05T00:00:00.000Z"]);
  });

  it("anchors on the earliest story date so no story lands before the first sprint", async () => {
    const { project, epic, ada } = await seed();
    const e = await epic("Search", "2025-09-29", "2025-10-31");
    const early = await prisma.userStory.create({
      data: { epicId: e.id, title: "Early", position: 0, startsAt: day("2025-09-22"), endsAt: day("2025-10-03") },
    });
    await moveOne(project.id, e.id, ada.id);
    const after = await prisma.epic.findUniqueOrThrow({ where: { id: e.id } });
    expect([iso(after.startsAt), iso(after.endsAt)]).toEqual(["2026-04-06T00:00:00.000Z", "2026-05-08T00:00:00.000Z"]);
    const story = await prisma.userStory.findUniqueOrThrow({ where: { id: early.id } });
    expect(iso(story.startsAt)).toBe("2026-03-30T00:00:00.000Z");
  });

  it("keeps an end-only epic's length from its earliest story", async () => {
    const { project, epic, ada } = await seed();
    const e = await epic("End only with stories", null, "2025-10-31");
    await prisma.userStory.create({
      data: { epicId: e.id, title: "S", position: 0, startsAt: day("2025-10-06"), endsAt: day("2025-10-17") },
    });
    await moveOne(project.id, e.id, ada.id);
    const after = await prisma.epic.findUniqueOrThrow({ where: { id: e.id } });
    expect([iso(after.startsAt), iso(after.endsAt)]).toEqual([null, "2026-04-24T00:00:00.000Z"]);
  });

  it("counts an epic that ended in the break as part of the term before it", async () => {
    const { project, epic } = await seed();
    const gap = await epic("Wrapped in the break", "2026-02-02", "2026-03-20");
    const list = await listCarryover(project.id, NOW);
    expect(list.sourceTerm).toBe("26W");
    expect(list.epics.map((e) => e.id)).toEqual([gap.id]);
  });

  it("targets the next term when today falls between terms", async () => {
    const { project, epic, ada } = await seed();
    const e = await epic("Winter work", "2026-01-12", "2026-03-06");
    const between = new Date("2026-03-20T16:00:00.000Z");
    const list = await listCarryover(project.id, between);
    expect([list.sourceTerm, list.targetTerm]).toEqual(["26W", "26S"]);
    expect(list.epics.map((x) => x.id)).toEqual([e.id]);
    await moveOne(project.id, e.id, ada.id, between);
    expect(iso((await prisma.epic.findUniqueOrThrow({ where: { id: e.id } })).startsAt)).toBe("2026-03-30T00:00:00.000Z");
  });

  it.each(["Monday", "None"] as const)(
    "starts at the term's first day when the term opens mid-week (%s sprints)",
    async (anchor) => {
      const { project, epic, ada } = await seed();
      await prisma.term.updateMany({ where: { code: "26S" }, data: { startDate: day("2026-04-01") } });
      await prisma.project.update({ where: { id: project.id }, data: { sprintAnchor: anchor } });
      const dated = await epic("Dated", "2025-09-22", "2025-10-31");
      const endOnly = await epic("End only", null, "2025-10-24");
      await applyCarryover(
        { projectId: project.id, epicIds: [dated.id, endOnly.id], archiveRest: false, actorId: ada.id },
        NOW,
      );
      const rows = new Map(
        (await prisma.epic.findMany({ where: { id: { in: [dated.id, endOnly.id] } } })).map((r) => [r.id, r]),
      );
      expect(iso(rows.get(dated.id)!.startsAt)).toBe("2026-04-01T00:00:00.000Z");
      expect(iso(rows.get(endOnly.id)!.endsAt)).toBe("2026-04-05T00:00:00.000Z");
    },
  );
});
