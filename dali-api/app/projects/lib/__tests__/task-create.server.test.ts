import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("../github-task-sync", () => ({
  createIssueForTask: vi.fn().mockResolvedValue(undefined),
  normalizeRepo: (s: string) => (s.includes("/") && !s.includes(" ") ? s : null),
}));
vi.mock("../task-notifications.server", () => ({ notifyTaskAssigned: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../task-position.server", () => ({ nextColumnPosition: vi.fn().mockResolvedValue(3) }));
vi.mock("../task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("../task-sprint.server")>()),
  loadBoardSprintContext: vi.fn().mockResolvedValue(null),
  isProductTrackingOn: vi.fn().mockResolvedValue(false),
}));

import { mockedPrisma } from "~/test-utils/prisma";
import { createIssueForTask } from "../github-task-sync";
import { notifyTaskAssigned } from "../task-notifications.server";
import { nextColumnPosition } from "../task-position.server";
import { createTask, TaskCreateError } from "../task-create.server";
import { isProductTrackingOn, loadBoardSprintContext } from "../task-sprint.server";
import { ms, sprintContext } from "./helpers/sprint-context";

const db = mockedPrisma();
const create = vi.fn();
const createMany = vi.fn();
const base = { projectId: "p1", actorId: "u1", title: "Send scope" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadBoardSprintContext).mockResolvedValue(null);
  vi.mocked(isProductTrackingOn).mockResolvedValue(false);
  create.mockResolvedValue({ id: "t1" });
  db.educationOffering.findUnique.mockResolvedValue({ id: "o1" } as never);
  db.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: ["example/repo"] } as never);
  db.userStory.findUnique.mockResolvedValue(null);
  db.epic.findUnique.mockResolvedValue(null);
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn({ task: { create }, taskAssignee: { createMany } }),
  );
});

const data = () => create.mock.calls[0][0].data;

describe("createTask status rule", () => {
  it.each([
    ["no status, no dueAt", {}, "Backlog"],
    ["no status, a dueAt", { dueAt: new Date("2026-12-01") }, "Todo"],
    ["explicit Todo, no dueAt", { status: "Todo" }, "Todo"],
    ["explicit InProgress, no dueAt", { status: "InProgress" }, "InProgress"],
  ])("%s lands in %s", async (_n, extra, expected) => {
    const out = await createTask({ ...base, ...extra });
    expect(out).toMatchObject({ id: "t1", status: expected, position: 3 });
    expect(nextColumnPosition).toHaveBeenCalledWith("p1", expected);
    expect(data()).toMatchObject({ status: expected, position: 3, createdById: "u1" });
  });

  it("rejects a blank title and an unknown status without writing", async () => {
    await expect(createTask({ ...base, title: "  " })).rejects.toMatchObject({ status: 400, message: "Title is required" });
    await expect(createTask({ ...base, status: "Nope" })).rejects.toMatchObject({ status: 400, message: "Invalid status" });
    expect(create).not.toHaveBeenCalled();
  });

  it("404s on a missing project", async () => {
    db.project.findUnique.mockResolvedValue(null);
    await expect(createTask(base)).rejects.toMatchObject({ status: 404 });
  });
});

describe("createTask fields", () => {
  it("trims the title, nulls a blank description and keeps optional fields off the row when unset", async () => {
    await createTask({ ...base, title: "  Send scope ", description: "   " });
    expect(data()).toEqual({
      projectId: "p1",
      title: "Send scope",
      description: null,
      status: "Backlog",
      position: 3,
      epicId: null,
      storyId: null,
      dueAt: null,
      dueAtDefault: false,
      sprintStartsOn: null,
      startsAt: null,
      createdById: "u1",
    });
  });

  it("stores priority, domain and source recording when given", async () => {
    await createTask({ ...base, priority: "High", domainId: "d1", sourceRecordingId: "rec1" });
    expect(data()).toMatchObject({ priority: "High", domainId: "d1", sourceRecordingId: "rec1" });
  });

  it("assigns and notifies assignees", async () => {
    await createTask({ ...base, assigneeUserIds: ["u2", "u3"] });
    expect(createMany).toHaveBeenCalledWith({
      data: [{ taskId: "t1", userId: "u2" }, { taskId: "t1", userId: "u3" }],
      skipDuplicates: true,
    });
    expect(notifyTaskAssigned).toHaveBeenCalledWith({ taskId: "t1", addedUserIds: ["u2", "u3"], actorUserId: "u1" });
  });

  it("does not notify when nobody is assigned", async () => {
    await createTask(base);
    expect(createMany).not.toHaveBeenCalled();
    expect(notifyTaskAssigned).not.toHaveBeenCalled();
  });
});

describe("createTask epic and story", () => {
  it("derives the epic from the story and ignores epicId", async () => {
    db.userStory.findUnique.mockResolvedValue({ epicId: "e-story", epic: { projectId: "p1" } } as never);
    await createTask({ ...base, storyId: "s1", epicId: "e-other" });
    expect(data()).toMatchObject({ storyId: "s1", epicId: "e-story" });
    expect(db.epic.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ["a story from another project", () => db.userStory.findUnique.mockResolvedValue({ epicId: "e", epic: { projectId: "x" } } as never), { storyId: "s1" }],
    ["an unknown story", () => db.userStory.findUnique.mockResolvedValue(null), { storyId: "s1" }],
    ["an epic from another project", () => db.epic.findUnique.mockResolvedValue({ projectId: "x" } as never), { epicId: "e1" }],
    ["an unknown epic", () => db.epic.findUnique.mockResolvedValue(null), { epicId: "e1" }],
  ])("rejects %s", async (_n, arrange, extra) => {
    arrange();
    await expect(createTask({ ...base, ...extra })).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
  });

  it("links a story-less task to an epic of this project", async () => {
    db.epic.findUnique.mockResolvedValue({ projectId: "p1" } as never);
    await createTask({ ...base, epicId: "e1" });
    expect(data()).toMatchObject({ epicId: "e1", storyId: null });
  });
});

describe("createTask GitHub mirror", () => {
  it("mirrors to a repo the project declares", async () => {
    await createTask({ ...base, mirrorToGithubRepo: "example/repo" });
    expect(createIssueForTask).toHaveBeenCalledWith("t1", "example/repo");
  });

  it("rejects a malformed repo and one the project does not declare", async () => {
    await expect(createTask({ ...base, mirrorToGithubRepo: "not a repo" })).rejects.toBeInstanceOf(TaskCreateError);
    await expect(createTask({ ...base, mirrorToGithubRepo: "someone/else" })).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
  });

  it("does not mirror by default", async () => {
    await createTask(base);
    expect(createIssueForTask).not.toHaveBeenCalled();
  });
});

describe("createTask sprint and default deadline", () => {
  beforeEach(() => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext());
  });

  it("files a planned task in the current sprint and fills the default deadline when tracking is on", async () => {
    vi.mocked(isProductTrackingOn).mockResolvedValue(true);
    const out = await createTask({ ...base, status: "Todo" });
    expect(data().sprintStartsOn).toEqual(new Date(ms("2026-10-05")));
    expect(data().dueAt).toEqual(new Date(ms("2026-10-11")));
    expect(data().dueAtDefault).toBe(true);
    expect(out).toMatchObject({ dueAtDefault: true, dueAt: new Date(ms("2026-10-11")) });
  });

  it("leaves the deadline empty when tracking is off, and never throws for it", async () => {
    await createTask({ ...base, status: "Todo" });
    expect(data()).toMatchObject({ dueAt: null, dueAtDefault: false });
    expect(data().sprintStartsOn).toEqual(new Date(ms("2026-10-05")));
  });

  it("keeps a hand-set deadline, flags it as not default, and snaps the sprint to it", async () => {
    vi.mocked(isProductTrackingOn).mockResolvedValue(true);
    const dueAt = new Date(ms("2026-10-20"));
    await createTask({ ...base, status: "Todo", dueAt });
    expect(data()).toMatchObject({ dueAt, dueAtDefault: false });
    expect(data().sprintStartsOn).toEqual(new Date(ms("2026-10-19")));
  });

  it("snaps an explicit sprint start and uses that sprint's default deadline", async () => {
    vi.mocked(isProductTrackingOn).mockResolvedValue(true);
    await createTask({ ...base, status: "Todo", sprintStartsOn: new Date(ms("2026-10-14")) });
    expect(data().sprintStartsOn).toEqual(new Date(ms("2026-10-12")));
    expect(data().dueAt).toEqual(new Date(ms("2026-10-18")));
  });

  it("keeps Backlog tasks out of any sprint and without a default deadline", async () => {
    vi.mocked(isProductTrackingOn).mockResolvedValue(true);
    await createTask({ ...base, status: "Backlog" });
    expect(data()).toMatchObject({ sprintStartsOn: null, dueAt: null, dueAtDefault: false });
  });

  it("gives boards with no sprints a null sprint start", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext({ anchor: "None" }));
    await createTask({ ...base, status: "Todo", dueAt: new Date(ms("2026-10-20")) });
    expect(data().sprintStartsOn).toBeNull();
  });
});

describe("createTask offering", () => {
  it("stores a known offering and rejects an unknown one without writing", async () => {
    await createTask({ ...base, offeringId: "o1" });
    expect(data()).toMatchObject({ offeringId: "o1" });
    db.educationOffering.findUnique.mockResolvedValue(null);
    await expect(createTask({ ...base, offeringId: "nope" })).rejects.toMatchObject({
      status: 400,
      message: "Offering not found",
    });
  });
});
