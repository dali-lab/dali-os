import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { loadOutreachExtras } from "~/alumni/lib/outreach-board.server";
import { liveInitiatives, openRoles } from "~/alumni/lib/outreach-model";
import { readProjectBacklogResource } from "~/mcp/resources/project-backlog";
import { runGetProjectOverview } from "~/mcp/tools/get-project-overview";
import { runGetTask } from "~/mcp/tools/get-task";
import { runListEpics } from "~/mcp/tools/list-epics";
import { runListMyTasks } from "~/mcp/tools/list-my-tasks";
import { loadPartnerProjectView } from "~/partners/lib/partner-project-view.server";
import { loadProjectRollups } from "../rollup-status.server";
import { bulkEditTasks, BulkRequestError } from "../task-bulk.server";
import { loadComposerBoardOptions } from "../task-composer-options.server";

const ARCHIVED = new Date("2026-12-01T00:00:00Z");

async function seed() {
  const ada = await makeUser();
  const project = await makeProject();
  const epic = (title: string, position: number, archivedAt: Date | null = null) =>
    prisma.epic.create({
      data: {
        projectId: project.id,
        title,
        position,
        archivedAt,
        startsAt: new Date("2026-04-06T00:00:00Z"),
        endsAt: new Date("2026-05-17T00:00:00Z"),
      },
    });
  const story = (epicId: string, title: string, position: number, archivedAt: Date | null = null) =>
    prisma.userStory.create({ data: { epicId, title, position, archivedAt } });
  const live = await epic("Live epic", 0);
  const old = await epic("Old epic", 1, ARCHIVED);
  const open = await story(live.id, "Open story", 0);
  const shelved = await story(live.id, "Shelved story", 1, ARCHIVED);
  const orphaned = await story(old.id, "Story under old epic", 0);
  const task = (title: string, epicId: string, storyId: string | null, status: "Todo" | "Done" = "Todo") =>
    prisma.task.create({
      data: {
        projectId: project.id,
        title,
        status,
        epicId,
        storyId,
        createdById: ada.id,
        assignees: { create: { userId: ada.id } },
      },
    });
  const tasks = {
    open: await task("In open story", live.id, open.id, "Done"),
    shelved: await task("In shelved story", live.id, shelved.id),
    orphaned: await task("Under old epic", old.id, orphaned.id),
  };
  return { ada, project, live, old, open, shelved, orphaned, tasks };
}

describe("archived epics and stories", () => {
  it("list_epics hides them by default and returns them with includeArchived", async () => {
    const s = await seed();
    const out = await runListEpics(s.ada.id, { projectId: s.project.id });
    expect(out.epics.map((e) => [e.title, e.stories.map((st) => st.title)])).toEqual([["Live epic", ["Open story"]]]);

    const all = await runListEpics(s.ada.id, { projectId: s.project.id, includeArchived: true });
    expect(all.epics.map((e) => [e.title, e.archivedAt, e.stories.map((st) => [st.title, st.archivedAt])])).toEqual([
      ["Live epic", null, [["Open story", null], ["Shelved story", ARCHIVED.toISOString()]]],
      ["Old epic", ARCHIVED.toISOString(), [["Story under old epic", null]]],
    ]);
  });

  it("rolls up an archived story but leaves it out of its epic", async () => {
    const s = await seed();
    const rollups = await loadProjectRollups(s.project.id);
    expect(rollups.stories.get(s.shelved.id)?.effective).toBe("Todo");
    expect(rollups.epics.get(s.live.id)?.effective).toBe("Done");
    expect(rollups.epics.get(s.old.id)).toBeDefined();
  });

  it("offers only live epics and their live stories to the task composer", async () => {
    const s = await seed();
    const options = await loadComposerBoardOptions(s.project.id, "Standard");
    expect(options.stories).toEqual([{ id: s.open.id, title: "Open story", epicId: s.live.id, epicTitle: "Live epic" }]);
    expect(options.epics).toEqual([{ id: s.live.id, title: "Live epic" }]);
  });

  it("refuses to bulk move tasks into an archived story or a story under an archived epic", async () => {
    const s = await seed();
    for (const storyId of [s.shelved.id, s.orphaned.id]) {
      await expect(
        bulkEditTasks({ projectId: s.project.id, taskIds: [s.tasks.open.id], op: { op: "story", storyId }, actorId: s.ada.id }),
      ).rejects.toEqual(new BulkRequestError("Story is archived", 400));
    }
    expect((await prisma.task.findUniqueOrThrow({ where: { id: s.tasks.open.id } })).storyId).toBe(s.open.id);
  });

  it("never picks an archived epic as the project's current epic", async () => {
    const s = await seed();
    await prisma.epic.update({ where: { id: s.live.id }, data: { statusOverride: "Done" } });
    await prisma.epic.update({ where: { id: s.old.id }, data: { statusOverride: "InProgress" } });
    const overview = await runGetProjectOverview({ projectId: s.project.id });
    expect(overview.currentEpic).toBeNull();
  });

  it("still names the archived epic and story of a task, flagged as archived", async () => {
    const s = await seed();
    const shelved = await runGetTask(s.ada.id, { taskId: s.tasks.shelved.id });
    expect(shelved.epic).toEqual({ id: s.live.id, title: "Live epic", archived: false });
    expect(shelved.story).toEqual({ id: s.shelved.id, title: "Shelved story", archived: true });
    const orphaned = await runGetTask(s.ada.id, { taskId: s.tasks.orphaned.id });
    expect(orphaned.epic).toEqual({ id: s.old.id, title: "Old epic", archived: true });
    expect(orphaned.story).toEqual({ id: s.orphaned.id, title: "Story under old epic", archived: true });
  });

  it("keeps tasks under archived parents in my tasks and the backlog, with their epic names", async () => {
    const s = await seed();
    const mine = await runListMyTasks(s.ada.id, {});
    expect(mine.tasks.map((t) => [t.title, t.epicTitle, t.epicArchived]).sort()).toEqual([
      ["In shelved story", "Live epic", false],
      ["Under old epic", "Old epic", true],
    ]);
    const backlog = JSON.parse(await readProjectBacklogResource(s.project.id)) as {
      tasks: { title: string; epicTitle: string; epicArchived: boolean }[];
    };
    expect(backlog.tasks.map((t) => [t.title, t.epicTitle, t.epicArchived]).sort()).toEqual([
      ["In shelved story", "Live epic", false],
      ["Under old epic", "Old epic", true],
    ]);
  });

  it("keeps archived epics and stories off the partner roadmap", async () => {
    const s = await seed();
    const view = await loadPartnerProjectView(s.project.id, null);
    expect(view!.epicDetails.map((e) => [e.title, e.stories.map((st) => st.title)])).toEqual([
      ["Live epic", ["Open story"]],
    ]);
    expect(view!.timelineEpics.map((e) => [e.title, e.stories.map((st) => st.title)])).toEqual([
      ["Live epic", ["Open story"]],
    ]);
  });

  it("keeps archived initiatives and roles in the outreach lookup, flagged, and out of the pickers", async () => {
    const s = await seed();
    const extras = await loadOutreachExtras(s.project.id);
    expect(
      extras.initiatives.map((i) => [i.title, i.archived, i.roles.map((r) => [r.title, r.archived])]),
    ).toEqual([
      ["Live epic", false, [["Open story", false], ["Shelved story", true]]],
      ["Old epic", true, [["Story under old epic", true]]],
    ]);
    expect(liveInitiatives(extras.initiatives).map((i) => [i.title, i.roles.map((r) => r.title)])).toEqual([
      ["Live epic", ["Open story"]],
    ]);
    expect(openRoles(extras.initiatives).map((r) => r.role.title)).toEqual(["Open story"]);
  });
});
