import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../task-sprint.server", () => ({ resnapProjectTasks: vi.fn().mockResolvedValue({ resnapped: 4 }) }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { resnapProjectTasks } from "../task-sprint.server";
import { SprintSettingsError, updateSprintSettings } from "../sprint-settings.server";

type Fn = ReturnType<typeof vi.fn>;
const ctx = { actorId: "u1" };
const db = prisma as unknown as {
  $transaction: Fn;
  project: { findUnique: Fn; update: Fn };
  scheduledMeeting: { findUnique: Fn };
};

beforeEach(() => {
  vi.clearAllMocks();
  db.project.findUnique.mockResolvedValue({ id: "p1", kind: "Standard" });
  db.project.update.mockResolvedValue({});
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  vi.mocked(resnapProjectTasks).mockResolvedValue({ resnapped: 4 });
});

const meeting = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  projectId: "p1",
  recurrenceRule: "FREQ=WEEKLY",
  isCoreMeeting: false,
  ...over,
});

describe("updateSprintSettings", () => {
  it("saves Monday, clears the other fields and re-snaps open tasks", async () => {
    const out = await updateSprintSettings("p1", { anchor: "Monday", weekday: 3, meetingId: "m1" }, ctx);
    expect(db.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { sprintAnchor: "Monday", sprintWeekday: null, sprintMeetingId: null },
    });
    expect(resnapProjectTasks).toHaveBeenCalledWith("p1", undefined, { kind: "member", userId: ctx.actorId });
    expect(out).toEqual({ anchor: "Monday", weekday: null, meetingId: null, resnapped: 4 });
  });

  it("saves a weekday between 0 and 6", async () => {
    await updateSprintSettings("p1", { anchor: "Weekday", weekday: 0 }, ctx);
    expect(db.project.update.mock.calls[0]![0].data).toMatchObject({ sprintAnchor: "Weekday", sprintWeekday: 0 });
  });

  it.each([[7], [-1], [1.5], ["3"], [undefined]])("rejects weekday %s without writing", async (weekday) => {
    await expect(updateSprintSettings("p1", { anchor: "Weekday", weekday }, ctx)).rejects.toMatchObject({ status: 400 });
    expect(db.project.update).not.toHaveBeenCalled();
    expect(resnapProjectTasks).not.toHaveBeenCalled();
  });

  it.each([["Fortnightly"], [3], [undefined]])("rejects anchor %s", async (anchor) => {
    await expect(updateSprintSettings("p1", { anchor }, ctx)).rejects.toBeInstanceOf(SprintSettingsError);
    expect(db.project.update).not.toHaveBeenCalled();
  });

  it("saves None with no weekday or meeting and re-snaps open tasks off their sprints", async () => {
    const out = await updateSprintSettings("p1", { anchor: "None", weekday: 3, meetingId: "m1" }, ctx);
    expect(db.project.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { sprintAnchor: "None", sprintWeekday: null, sprintMeetingId: null },
    });
    expect(resnapProjectTasks).toHaveBeenCalledWith("p1", undefined, { kind: "member", userId: ctx.actorId });
    expect(out).toMatchObject({ anchor: "None", weekday: null, meetingId: null });
  });

  it("404s a missing project", async () => {
    db.project.findUnique.mockResolvedValue(null);
    await expect(updateSprintSettings("p1", { anchor: "Monday" }, ctx)).rejects.toMatchObject({ status: 404 });
  });

  describe("meeting anchor", () => {
    it("accepts a recurring meeting scoped to the project", async () => {
      db.scheduledMeeting.findUnique.mockResolvedValue(meeting());
      const out = await updateSprintSettings("p1", { anchor: "Meeting", meetingId: "m1" }, ctx);
      expect(out).toMatchObject({ anchor: "Meeting", meetingId: "m1" });
      expect(db.project.update.mock.calls[0]![0].data).toEqual({
        sprintAnchor: "Meeting",
        sprintWeekday: null,
        sprintMeetingId: "m1",
      });
    });

    it("requires a meeting id", async () => {
      await expect(updateSprintSettings("p1", { anchor: "Meeting" }, ctx)).rejects.toMatchObject({ status: 400 });
    });

    it("rejects an unknown meeting and one scoped to another project", async () => {
      db.scheduledMeeting.findUnique.mockResolvedValue(null);
      await expect(updateSprintSettings("p1", { anchor: "Meeting", meetingId: "m1" }, ctx)).rejects.toMatchObject({ status: 400 });
      db.scheduledMeeting.findUnique.mockResolvedValue(meeting({ projectId: "other" }));
      await expect(updateSprintSettings("p1", { anchor: "Meeting", meetingId: "m1" }, ctx)).rejects.toMatchObject({ status: 400 });
      expect(db.project.update).not.toHaveBeenCalled();
    });

    it("rejects a meeting that does not recur", async () => {
      db.scheduledMeeting.findUnique.mockResolvedValue(meeting({ recurrenceRule: null }));
      await expect(updateSprintSettings("p1", { anchor: "Meeting", meetingId: "m1" }, ctx)).rejects.toMatchObject({
        message: "Choose a recurring meeting",
      });
    });

    it("scopes the Core board to Core meetings instead of a project", async () => {
      db.project.findUnique.mockResolvedValue({ id: "core", kind: "CoreBoard" });
      db.scheduledMeeting.findUnique.mockResolvedValue(meeting({ projectId: null, isCoreMeeting: true }));
      await updateSprintSettings("core", { anchor: "Meeting", meetingId: "m1" }, ctx);
      expect(db.project.update).toHaveBeenCalled();
      db.project.update.mockClear();
      db.scheduledMeeting.findUnique.mockResolvedValue(meeting({ projectId: "core", isCoreMeeting: false }));
      await expect(updateSprintSettings("core", { anchor: "Meeting", meetingId: "m1" }, ctx)).rejects.toMatchObject({ status: 400 });
      expect(db.project.update).not.toHaveBeenCalled();
    });
  });
});

describe("updateSprintSettings events", () => {
  it("emits project.sprint_settings.changed in the update transaction", async () => {
    const request = new Request("http://x");
    await updateSprintSettings("p1", { anchor: "Weekday", weekday: 2 }, { actorId: "u1", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.sprint_settings.changed",
      entityId: "p1",
      actor: { kind: "member", userId: "u1" },
      data: { anchor: "Weekday", weekday: 2, meetingId: null },
      request,
    });
  });

  it("emits nothing when the input is rejected or the write throws", async () => {
    await expect(updateSprintSettings("p1", { anchor: "Weekday" }, ctx)).rejects.toBeInstanceOf(SprintSettingsError);
    db.project.update.mockRejectedValueOnce(new Error("db down"));
    await expect(updateSprintSettings("p1", { anchor: "Monday" }, ctx)).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
    expect(resnapProjectTasks).not.toHaveBeenCalled();
  });
});
