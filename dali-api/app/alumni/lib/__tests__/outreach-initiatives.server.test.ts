import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  communityEvent: { findUnique: vi.fn() },
  scheduledMeeting: { findUnique: vi.fn() },
  epic: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  userStory: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  task: { findMany: vi.fn(), update: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/projects/lib/task-create.server", async () => {
  class TaskCreateError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return { createTask: vi.fn(), TaskCreateError };
});
vi.mock("../outreach-board.server", () => ({ getAlumniOutreachProject: vi.fn().mockResolvedValue({ id: "p1", name: "Alumni outreach" }) }));

import { createTask, TaskCreateError } from "~/projects/lib/task-create.server";
import {
  addAlumsToRole,
  parseInitiativeInput,
  saveInitiative,
  type InitiativeInput,
} from "../outreach-initiatives.server";

const input = (over: Record<string, unknown> = {}) => ({ title: "Winter meetup", roles: [{ title: "Panelist", slots: 2 }], ...over });

describe("parseInitiativeInput", () => {
  it("parses dates, owner, link and roles", () => {
    const out = parseInitiativeInput(input({ startsAt: "2027-01-27", ownerId: "u1", communityEventId: "ev1", roles: [{ title: " Venue scout ", slots: "3" }, { title: "Host" }] }));
    expect(out).toMatchObject({ title: "Winter meetup", ownerId: "u1", communityEventId: "ev1", scheduledMeetingId: null });
    expect(out.startsAt).toEqual(new Date("2027-01-27"));
    expect(out.roles).toEqual([
      { id: undefined, title: "Venue scout", slots: 3 },
      { id: undefined, title: "Host", slots: null },
    ]);
  });

  it.each([
    ["no name", { title: " " }],
    ["a long name", { title: "x".repeat(121) }],
    ["an end before the start", { startsAt: "2027-02-01", endsAt: "2027-01-01" }],
    ["a bad date", { startsAt: "nope" }],
    ["both an event and a meeting", { communityEventId: "a", scheduledMeetingId: "b" }],
    ["an unnamed role", { roles: [{ title: " " }] }],
    ["zero slots", { roles: [{ title: "A", slots: 0 }] }],
    ["fractional slots", { roles: [{ title: "A", slots: 1.5 }] }],
    ["too many slots", { roles: [{ title: "A", slots: 501 }] }],
    ["too many roles", { roles: Array.from({ length: 31 }, () => ({ title: "A" })) }],
  ])("rejects %s", (_name, over) => {
    expect(() => parseInitiativeInput(input(over))).toThrow(expect.objectContaining({ status: 400 }));
  });

  it("rejects a non-object", () => {
    expect(() => parseInitiativeInput(null)).toThrow();
  });
});

describe("saveInitiative", () => {
  const parsed = (over: Partial<InitiativeInput> = {}): InitiativeInput => ({
    ...parseInitiativeInput(input()),
    ...over,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    db.user.findUnique.mockResolvedValue({ id: "u1" });
    db.epic.findFirst.mockResolvedValue({ position: 2 });
    db.epic.create.mockResolvedValue({ id: "e1" });
    db.task.findMany.mockResolvedValue([]);
  });

  it("creates the epic after the last one with its roles as stories", async () => {
    expect(await saveInitiative(parsed())).toEqual({ id: "e1" });
    expect(db.epic.create.mock.calls[0]![0].data).toMatchObject({
      projectId: "p1",
      title: "Winter meetup",
      position: 3,
      stories: { create: [{ title: "Panelist", slots: 2, position: 0 }] },
    });
  });

  it("checks the owner, event and meeting exist", async () => {
    db.user.findUnique.mockResolvedValue(null);
    await expect(saveInitiative(parsed({ ownerId: "x" }))).rejects.toMatchObject({ status: 400, message: "Owner not found" });
    db.communityEvent.findUnique.mockResolvedValue(null);
    await expect(saveInitiative(parsed({ communityEventId: "x" }))).rejects.toMatchObject({ message: "Event not found" });
    db.scheduledMeeting.findUnique.mockResolvedValue(null);
    await expect(saveInitiative(parsed({ scheduledMeetingId: "x" }))).rejects.toMatchObject({ message: "Meeting not found" });
    expect(db.epic.create).not.toHaveBeenCalled();
  });

  it("updates roles in place, retitles their cards, adds new roles and drops only empty removed ones", async () => {
    db.epic.findUnique.mockResolvedValue({
      id: "e1",
      projectId: "p1",
      stories: [
        { id: "r1", title: "Panelist", _count: { tasks: 1 } },
        { id: "r2", title: "Gone empty", _count: { tasks: 0 } },
        { id: "r3", title: "Gone with cards", _count: { tasks: 2 } },
      ],
    });
    db.task.findMany.mockResolvedValue([{ id: "t1", alum: { firstName: "Ada", lastName: "Lovelace" } }]);
    await saveInitiative(
      parsed({ id: "e1", roles: [{ id: "r1", title: "Speaker", slots: 3 }, { title: "Host", slots: null }] }),
    );
    expect(db.userStory.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { title: "Speaker", slots: 3, position: 0 } });
    expect(db.task.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { title: "Ada Lovelace · Speaker" } });
    expect(db.userStory.create).toHaveBeenCalledWith({ data: { epicId: "e1", title: "Host", slots: null, position: 1 } });
    expect(db.userStory.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["r2"] } } });
  });

  it("keeps an archived role that the form leaves out", async () => {
    db.epic.findUnique.mockResolvedValue({
      id: "e1",
      projectId: "p1",
      stories: [
        { id: "r1", title: "Panelist", archivedAt: null, _count: { tasks: 0 } },
        { id: "r2", title: "Shelved", archivedAt: new Date("2026-12-01"), _count: { tasks: 0 } },
        { id: "r3", title: "Gone", archivedAt: null, _count: { tasks: 0 } },
      ],
    });
    await saveInitiative(parsed({ id: "e1", roles: [{ id: "r1", title: "Panelist", slots: 1 }] }));
    expect(db.userStory.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["r3"] } } });
  });

  it("does not retitle cards when the role name is unchanged", async () => {
    db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", stories: [{ id: "r1", title: "Panelist", _count: { tasks: 1 } }] });
    await saveInitiative(parsed({ id: "e1", roles: [{ id: "r1", title: "Panelist", slots: 1 }] }));
    expect(db.task.update).not.toHaveBeenCalled();
  });

  it("rejects an initiative from another board and a role from another initiative", async () => {
    db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "other", stories: [] });
    await expect(saveInitiative(parsed({ id: "e1" }))).rejects.toMatchObject({ status: 404 });
    db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", stories: [] });
    await expect(saveInitiative(parsed({ id: "e1", roles: [{ id: "zz", title: "A", slots: null }] }))).rejects.toMatchObject({ status: 404 });
  });
});

describe("addAlumsToRole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.userStory.findUnique.mockResolvedValue({ id: "r1", epic: { projectId: "p1" } });
    db.task.findMany.mockResolvedValue([]);
    vi.mocked(createTask).mockImplementation(async (a) => ({ id: `t-${a.alumId}` }) as never);
  });

  it("creates Not asked cards owned by the creator and reports counts", async () => {
    const out = await addAlumsToRole({ alumIds: ["a1", "a2", "a1"], storyId: "r1", actorId: "u1" });
    expect(out).toEqual({ created: 2, skipped: 0, failed: 0, taskIds: ["t-a1", "t-a2"] });
    expect(vi.mocked(createTask).mock.calls[0]![0]).toMatchObject({
      projectId: "p1",
      status: "Todo",
      storyId: "r1",
      alumId: "a1",
      assigneeUserIds: ["u1"],
      offTeam: "skip",
    });
  });

  it("skips alumni who already have an open card for the role and counts them", async () => {
    db.task.findMany.mockResolvedValue([{ alumId: "a1" }]);
    const out = await addAlumsToRole({ alumIds: ["a1", "a2"], storyId: "r1", actorId: "u1" });
    expect(out).toMatchObject({ created: 1, skipped: 1, failed: 0 });
    expect(createTask).toHaveBeenCalledTimes(1);
    expect(db.task.findMany.mock.calls[0]![0].where).toMatchObject({ archivedAt: null, status: { not: "Cancelled" } });
  });

  it("counts a race on the unique index as skipped and other errors as failed", async () => {
    vi.mocked(createTask)
      .mockRejectedValueOnce(new TaskCreateError("That alum already has an open card for this role", 400))
      .mockRejectedValueOnce(new TaskCreateError("Alum not found", 400));
    const out = await addAlumsToRole({ alumIds: ["a1", "a2"], storyId: "r1", actorId: "u1" });
    expect(out).toMatchObject({ created: 0, skipped: 1, failed: 1 });
  });

  it("leaves the card unassigned when the owner is cleared", async () => {
    await addAlumsToRole({ alumIds: ["a1"], storyId: "r1", actorId: "u1", ownerId: null });
    expect(vi.mocked(createTask).mock.calls[0]![0].assigneeUserIds).toEqual([]);
  });

  it("rejects an archived role, or a role under an archived initiative, without creating cards", async () => {
    db.userStory.findUnique.mockResolvedValue({ id: "r1", archivedAt: new Date(), epic: { projectId: "p1", archivedAt: null } });
    await expect(addAlumsToRole({ alumIds: ["a1"], storyId: "r1", actorId: "u1" })).rejects.toMatchObject({
      status: 400,
      message: "This role is archived",
    });
    db.userStory.findUnique.mockResolvedValue({ id: "r1", archivedAt: null, epic: { projectId: "p1", archivedAt: new Date() } });
    await expect(addAlumsToRole({ alumIds: ["a1"], storyId: "r1", actorId: "u1" })).rejects.toMatchObject({ status: 400 });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("rejects an empty list and a role from another board", async () => {
    await expect(addAlumsToRole({ alumIds: [], storyId: "r1", actorId: "u1" })).rejects.toMatchObject({ status: 400 });
    db.userStory.findUnique.mockResolvedValue({ id: "r1", epic: { projectId: "other" } });
    await expect(addAlumsToRole({ alumIds: ["a1"], storyId: "r1", actorId: "u1" })).rejects.toMatchObject({ status: 404 });
    expect(createTask).not.toHaveBeenCalled();
  });
});
