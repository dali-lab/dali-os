import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../github-task-sync", () => ({
  createIssueForTask: vi.fn().mockResolvedValue(undefined),
  normalizeRepo: (s: string) => (s.includes("/") && !s.includes(" ") ? s : null),
}));
vi.mock("../task-notifications.server", () => ({ notifyTaskAssigned: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../project-team.server", async (orig) => ({
  ...(await orig<typeof import("../project-team.server")>()),
  offTeamUserIds: vi.fn(async (_projectId: string, ids: readonly string[]) => ids.filter((id) => id.startsWith("off"))),
}));
vi.mock("../task-position.server", () => ({ nextColumnPosition: vi.fn().mockResolvedValue(3) }));
vi.mock("../education-board.server", () => ({ isLinkableOffering: vi.fn().mockResolvedValue(true) }));
vi.mock("../task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("../task-sprint.server")>()),
  loadBoardSprintContext: vi.fn().mockResolvedValue(null),
}));

import { mockedPrisma } from "~/test-utils/prisma";
import { emit } from "~/lib/events/emit.server";
import { createIssueForTask } from "../github-task-sync";
import { notifyTaskAssigned } from "../task-notifications.server";
import { isLinkableOffering } from "../education-board.server";
import { nextColumnPosition } from "../task-position.server";
import { createTask, TaskCreateError } from "../task-create.server";
import { loadBoardSprintContext } from "../task-sprint.server";
import { ms, sprintContext } from "./helpers/sprint-context";

const db = mockedPrisma();
const create = vi.fn();
const createMany = vi.fn();
const base = { projectId: "p1", actorId: "u1", title: "Send scope" };

beforeEach(() => {
  process.env.GITHUB_ORG = "example";
  vi.clearAllMocks();
  vi.mocked(loadBoardSprintContext).mockResolvedValue(null);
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

  it("rejects an assignee off the project team as a 400 and notifies no one", async () => {
    const err = await createTask({ ...base, assigneeUserIds: ["u2", "off1"] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TaskCreateError);
    expect(err).toMatchObject({ message: "Assignees must be on the project team.", status: 400 });
    expect(createMany).not.toHaveBeenCalled();
    expect(notifyTaskAssigned).not.toHaveBeenCalled();
  });

  it("drops off-team assignees instead of failing when the caller asks to skip them", async () => {
    await createTask({ ...base, assigneeUserIds: ["u2", "off1"], offTeam: "skip" });
    expect(createMany).toHaveBeenCalledWith({ data: [{ taskId: "t1", userId: "u2" }], skipDuplicates: true });
    expect(notifyTaskAssigned).toHaveBeenCalledWith({ taskId: "t1", addedUserIds: ["u2"], actorUserId: "u1" });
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
    ["an archived epic", () => db.epic.findUnique.mockResolvedValue({ projectId: "p1", archivedAt: new Date() } as never), { epicId: "e1" }],
    [
      "an archived story",
      () => db.userStory.findUnique.mockResolvedValue({ epicId: "e", archivedAt: new Date(), epic: { projectId: "p1", archivedAt: null } } as never),
      { storyId: "s1" },
    ],
    [
      "a story under an archived epic",
      () => db.userStory.findUnique.mockResolvedValue({ epicId: "e", archivedAt: null, epic: { projectId: "p1", archivedAt: new Date() } } as never),
      { storyId: "s1" },
    ],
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

  it("rejects a declared repo outside the allowed organizations", async () => {
    db.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: ["other-org/private"] } as never);
    await expect(createTask({ ...base, mirrorToGithubRepo: "other-org/private" })).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
    expect(createIssueForTask).not.toHaveBeenCalled();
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

  it("files a planned task in the current sprint and fills the default deadline with no feature flag involved", async () => {
    const out = await createTask({ ...base, status: "Todo" });
    expect(data().sprintStartsOn).toEqual(new Date(ms("2026-10-05")));
    expect(data().dueAt).toEqual(new Date(ms("2026-10-11")));
    expect(data().dueAtDefault).toBe(true);
    expect(out).toMatchObject({ dueAtDefault: true, dueAt: new Date(ms("2026-10-11")) });
  });

  it("keeps a hand-set deadline, flags it as not default, and snaps the sprint to it", async () => {
    const dueAt = new Date(ms("2026-10-20"));
    await createTask({ ...base, status: "Todo", dueAt });
    expect(data()).toMatchObject({ dueAt, dueAtDefault: false });
    expect(data().sprintStartsOn).toEqual(new Date(ms("2026-10-19")));
  });

  it("snaps an explicit sprint start and uses that sprint's default deadline", async () => {
    await createTask({ ...base, status: "Todo", sprintStartsOn: new Date(ms("2026-10-14")) });
    expect(data().sprintStartsOn).toEqual(new Date(ms("2026-10-12")));
    expect(data().dueAt).toEqual(new Date(ms("2026-10-18")));
  });

  it("keeps Backlog tasks out of any sprint and without a default deadline", async () => {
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

describe("createTask on the Education board", () => {
  const edu = { ...base, projectId: "edu" };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-07T15:00:00Z"));
    db.project.findUnique.mockResolvedValue({ id: "edu", repoUrls: [], kind: "EducationBoard" } as never);
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext({ anchor: "None", kind: "EducationBoard", today: "2026-10-07" }));
    vi.mocked(isLinkableOffering).mockResolvedValue(true);
    (db as unknown as { educationSession: { findFirst: ReturnType<typeof vi.fn> } }).educationSession.findFirst.mockResolvedValue({
      datetime: new Date("2026-10-15T22:00:00Z"),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("defaults the deadline to the day before the offering's next session", async () => {
    await createTask({ ...edu, status: "Todo", offeringId: "o1" });
    expect(data()).toMatchObject({
      dueAt: new Date("2026-10-14T00:00:00Z"),
      dueAtDefault: true,
      sprintStartsOn: null,
      offeringId: "o1",
    });
  });

  it("defaults to the end of the week with no offering", async () => {
    await createTask({ ...edu, status: "Todo" });
    expect(data()).toMatchObject({ dueAt: new Date("2026-10-11T00:00:00Z"), dueAtDefault: true, sprintStartsOn: null });
  });

  it("leaves Backlog tasks undated and keeps a hand-picked deadline", async () => {
    await createTask({ ...edu, offeringId: "o1" });
    expect(data()).toMatchObject({ dueAt: null, dueAtDefault: false });
    create.mockClear();
    await createTask({ ...edu, status: "Todo", dueAt: new Date("2026-10-30T00:00:00Z") });
    expect(data()).toMatchObject({ dueAt: new Date("2026-10-30T00:00:00Z"), dueAtDefault: false });
  });

  it("rejects an offering that is archived or over", async () => {
    vi.mocked(isLinkableOffering).mockResolvedValue(false);
    await expect(createTask({ ...edu, offeringId: "old" })).rejects.toMatchObject({
      status: 400,
      message: "Choose a current or upcoming offering",
    });
    expect(create).not.toHaveBeenCalled();
  });

  it("does not apply the offering check to other boards", async () => {
    vi.mocked(isLinkableOffering).mockResolvedValue(false);
    db.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: [], kind: "Standard" } as never);
    await createTask({ ...base, offeringId: "o1" });
    expect(data()).toMatchObject({ offeringId: "o1" });
  });
});

describe("createTask on the alumni outreach board", () => {
  const card = { ...base, title: "", storyId: "s1", alumId: "a1" };

  beforeEach(() => {
    db.project.findUnique.mockResolvedValue({ id: "p1", repoUrls: [], kind: "AlumniOutreach" } as never);
    db.userStory.findUnique.mockResolvedValue({ title: "Panelist", epicId: "e1", epic: { projectId: "p1" } } as never);
    db.user.findUnique.mockResolvedValue({ firstName: "Ada", lastName: "Lovelace", membershipStatus: "Alumni" } as never);
  });

  it("defaults to Todo, never Backlog, when no status or deadline is given", async () => {
    const out = await createTask(card);
    expect(out.status).toBe("Todo");
    expect(data()).toMatchObject({ status: "Todo", dueAt: null });
  });

  it("titles the card with the alum name and role and stores alumId", async () => {
    await createTask(card);
    expect(data()).toMatchObject({ title: "Ada Lovelace · Panelist", alumId: "a1", storyId: "s1", epicId: "e1" });
  });

  it("requires an alum and a role", async () => {
    await expect(createTask({ ...card, alumId: null })).rejects.toMatchObject({ status: 400, message: "Choose an alum" });
    await expect(createTask({ ...card, storyId: null })).rejects.toMatchObject({ status: 400, message: "Choose a role" });
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects a user who is not an alum", async () => {
    db.user.findUnique.mockResolvedValue({ firstName: "Grace", lastName: "Hopper", membershipStatus: "Member" } as never);
    await expect(createTask(card)).rejects.toMatchObject({ status: 400, message: "Alum not found" });
    expect(create).not.toHaveBeenCalled();
  });

  it("explains a duplicate open card for the same alum and role", async () => {
    db.$transaction.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    await expect(createTask(card)).rejects.toMatchObject({
      status: 400,
      message: "That alum already has an open card for this role",
    });
  });

  it("rejects Backlog without writing", async () => {
    await expect(createTask({ ...card, status: "Backlog" })).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
  });

  it("skips the default deadline fill", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext({ anchor: "Monday", kind: "AlumniOutreach" }));
    await createTask({ ...card, status: "Todo" });
    expect(data()).toMatchObject({ dueAt: null, dueAtDefault: false });
  });

  it("keeps an explicit deadline", async () => {
    const dueAt = new Date("2026-12-01");
    await createTask({ ...card, dueAt });
    expect(data()).toMatchObject({ status: "Todo", dueAt });
  });
});

describe("createTask alumId outside the outreach board", () => {
  it("rejects an alum on a standard board", async () => {
    await expect(createTask({ ...base, alumId: "a1" })).rejects.toMatchObject({ status: 400 });
    expect(create).not.toHaveBeenCalled();
  });

  it("still requires a title", async () => {
    await expect(createTask({ ...base, title: "  " })).rejects.toMatchObject({ status: 400, message: "Title is required" });
  });
});

describe("createTask on a standard board", () => {
  it("still fills the default deadline", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(sprintContext());
    await createTask({ ...base, status: "Todo" });
    expect(data().dueAtDefault).toBe(true);
  });
});

describe("createTask events", () => {
  const actor = { kind: "member", userId: "u1" };

  it("emits task.created inside the transaction", async () => {
    const request = new Request("http://x");
    await createTask({ ...base, request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      type: "task.created",
      entityId: "t1",
      actor,
      data: { projectId: "p1", status: "Backlog" },
      request,
    });
  });

  it("emits task.assignees.changed when assignees are set", async () => {
    await createTask({ ...base, assigneeUserIds: ["u2"] });
    expect(emit).toHaveBeenCalledWith(expect.anything(), {
      type: "task.assignees.changed",
      entityId: "t1",
      actor,
      data: { projectId: "p1", added: ["u2"], removed: [] },
      request: undefined,
    });
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { task: { create }, taskAssignee: { createMany } };
    await createTask(base, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "task.created" }));
  });

  it("emits nothing and fires no side effects when the write throws", async () => {
    create.mockRejectedValue(new Error("db down"));
    await expect(createTask({ ...base, assigneeUserIds: ["u2"], mirrorToGithubRepo: "example/repo" })).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyTaskAssigned).not.toHaveBeenCalled();
    expect(createIssueForTask).not.toHaveBeenCalled();
  });

  it("notifies only after the transaction resolves", async () => {
    let inside = false;
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      inside = true;
      const out = await fn({ task: { create }, taskAssignee: { createMany } });
      expect(notifyTaskAssigned).not.toHaveBeenCalled();
      inside = false;
      return out;
    });
    await createTask({ ...base, assigneeUserIds: ["u2"] });
    expect(inside).toBe(false);
    expect(notifyTaskAssigned).toHaveBeenCalledOnce();
  });
});
