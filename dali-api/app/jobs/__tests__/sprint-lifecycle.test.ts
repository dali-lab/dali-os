import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/slack/lib/slack-client", () => ({
  slackConfigured: vi.fn().mockReturnValue(true),
  postMessage: vi.fn(),
}));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn().mockResolvedValue({ id: "ob1", deduped: false }),
  drainNow: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/notify.server", () => ({
  notify: vi.fn().mockResolvedValue({ inApp: 2, emailed: 0, slackDmed: 0 }),
}));
vi.mock("~/projects/lib/project-team.server", () => ({
  resolveProjectTeam: vi.fn().mockResolvedValue({ kind: "CoreBoard", memberIds: new Set(["c1"]), source: "core" }),
}));
vi.mock("~/projects/lib/sprint-boundaries.server", () => ({ loadMeetingDates: vi.fn().mockResolvedValue([]) }));
vi.mock("~/projects/lib/project-members.server", () => ({
  currentProjectParticipantIds: vi.fn().mockResolvedValue(new Set(["u1", "u2"])),
}));

import { prisma } from "~/lib/db.server";
import { postMessage } from "~/slack/lib/slack-client";
import { notify } from "~/lib/notify.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { currentProjectParticipantIds } from "~/projects/lib/project-members.server";
import { loadMeetingDates } from "~/projects/lib/sprint-boundaries.server";
import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import { runSprintLifecycle } from "~/jobs/sprint-lifecycle.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockPost = postMessage as unknown as ReturnType<typeof vi.fn>;
const mockEnqueue = enqueueOutbound as unknown as ReturnType<typeof vi.fn>;
const mockDrain = drainNow as unknown as ReturnType<typeof vi.fn>;
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;
const mockParticipants =
  currentProjectParticipantIds as unknown as ReturnType<typeof vi.fn>;

// Term: Mon Jun 29 → Sep 1. Sprint 1 = Jun 29–Jul 5, Sprint 2 = Jul 6–12, Sprint 3 = Jul 13…
// NOW = Mon Jul 13 → yesterday Jul 12 = the last day of Sprint 2, so Sprint 2 just
// closed. The band key is the UTC midnight of Jul 6.
const NOW = new Date("2026-07-13T12:00:00Z");
const MID = new Date("2026-07-15T12:00:00Z"); // yesterday (Jul 14) is mid-sprint
const SPRINT2_KEY = Date.UTC(2026, 6, 6);

function counts(c: { done: number; moved: number; cancelled: number }) {
  mockPrisma.task.count.mockImplementation(async (arg: { where: { status: unknown } }) =>
    arg.where.status === "Done" ? c.done : c.moved,
  );
  mockPrisma.taskStatusChange = { count: vi.fn().mockResolvedValue(c.cancelled) };
}

function activeProject(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "DALI OS",
    kind: "Standard",
    sprintAnchor: "Monday",
    sprintWeekday: null,
    sprintMeetingId: null,
    slackChannelId: "C123",
    projectTerms: [
      {
        term: {
          id: "term1",
          startDate: new Date("2026-06-29T00:00:00Z"),
          endDate: new Date("2026-09-01T00:00:00Z"),
        },
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NOTIFY_SLACK_DM_OVERRIDE = "1"; // non-prod test env
  mockPrisma.project.findMany.mockResolvedValue([activeProject()]);
  counts({ done: 1, moved: 1, cancelled: 0 });
  mockParticipants.mockResolvedValue(new Set(["u1", "u2"]));
  mockNotify.mockResolvedValue({ inApp: 2, emailed: 0, slackDmed: 0 });
});

afterEach(() => {
  delete process.env.NOTIFY_SLACK_DM_OVERRIDE;
});

describe("sprint-lifecycle (per-sprint wrap-up)", () => {
  it("uses the Eastern calendar date, so Sunday evening ET is not Monday", async () => {
    const sundayEveningEt = new Date("2026-07-13T02:00:00Z");
    const result = await runSprintLifecycle({ now: sundayEveningEt, lastSuccessAt: null, settings: {} });
    expect(result.items).toBe(0);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("notifies members and posts to Slack the day after a sprint ends", async () => {
    const result = await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(mockParticipants).toHaveBeenCalledWith("p1");
    expect(mockNotify).toHaveBeenCalledTimes(1);
    const arg = mockNotify.mock.calls[0][0];
    expect(arg.eventType).toBe("project.sprint_closed");
    expect(arg.message.vars.itemTitle).toBe("Sprint 2");
    expect(arg.message.vars.contextName).toBe("DALI OS");
    expect(arg.message.vars.itemDetail).toContain("1 of 2 tasks done");
    expect(arg.message.link).toBe("/projects/p1?tab=board");
    expect(arg.message.dedupKey).toBe(`sprint-closed:p1:${SPRINT2_KEY}`);
    expect(arg.recipients.map((r: { userId: string }) => r.userId).sort()).toEqual(["u1", "u2"]);

    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    const row = mockEnqueue.mock.calls[0][0];
    expect(row.channel).toBe("slack_channel");
    expect(row.target).toBe("C123");
    expect(row.dedupKey).toBe(`slack.sprint_closed:p1:${SPRINT2_KEY}`);
    expect(row.slackText).toContain("*Sprint 2* wrapped up");
    expect(row.slackText).toContain("1 of 2 tasks done");
    expect(mockDrain).toHaveBeenCalledWith(["ob1"]);
    expect(mockPost).not.toHaveBeenCalled();
    expect(result.items).toBe(1);
  });

  it("does nothing when no sprint ended yesterday", async () => {
    const result = await runSprintLifecycle({ now: MID, lastSuccessAt: null, settings: {} });
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("skips a re-fired tick (in-app already claimed) and leaves dedup to the outbox", async () => {
    mockNotify.mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 });
    const result = await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    expect(mockEnqueue.mock.calls[0][0].dedupKey).toBe(`slack.sprint_closed:p1:${SPRINT2_KEY}`);
    expect(result.items).toBe(0);
  });

  it("skips the wrap-up entirely when nobody is currently on the project", async () => {
    mockParticipants.mockResolvedValue(new Set());
    const result = await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("skips an empty sprint (no tasks due in it)", async () => {
    counts({ done: 0, moved: 0, cancelled: 0 });
    const result = await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockNotify).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("skips the Slack post when the project has no channel", async () => {
    mockPrisma.project.findMany.mockResolvedValue([activeProject({ slackChannelId: null })]);
    const result = await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(result.items).toBe(1);
  });

  it("gates the channel post to prod without the override", async () => {
    delete process.env.NOTIFY_SLACK_DM_OVERRIDE;
    const result = await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(result.items).toBe(1);
  });

  it("keeps going through the batch when one project's wrap-up throws", async () => {
    mockPrisma.project.findMany.mockResolvedValue([
      activeProject(),
      activeProject({ id: "p2" }),
    ]);
    mockPrisma.task.count.mockRejectedValueOnce(new Error("boom"));
    const result = await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(result.items).toBe(1);
    expect(result.note).toContain("1 wrap-up(s) failed");
  });

  it("keeps going when one project's enqueue throws", async () => {
    mockPrisma.project.findMany.mockResolvedValue([
      activeProject(),
      activeProject({ id: "p2", slackChannelId: "C456" }),
    ]);
    mockEnqueue
      .mockRejectedValueOnce(new Error("db down"))
      .mockResolvedValueOnce({ id: "ob2", deduped: false });
    const result = await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockEnqueue).toHaveBeenCalledTimes(2);
    expect(mockDrain).toHaveBeenCalledWith(["ob2"]);
    expect(result.note).toContain("1 wrap-up(s) failed");
  });

  it("counts done and cancelled by completedAt and status change, and names moved tasks", async () => {
    counts({ done: 3, moved: 2, cancelled: 1 });
    await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    const detail = mockNotify.mock.calls[0][0].message.vars.itemDetail;
    expect(detail).toBe("3 of 5 tasks done. 2 moved to the next sprint. 1 cancelled.");

    const doneQuery = mockPrisma.task.count.mock.calls.find((c) => c[0].where.status === "Done")![0];
    expect(doneQuery.where.completedAt).toEqual({ gte: new Date(SPRINT2_KEY), lt: new Date(SPRINT2_KEY + 7 * 86_400_000) });
    const movedQuery = mockPrisma.task.count.mock.calls.find((c) => c[0].where.status !== "Done")![0];
    expect(movedQuery.where.OR[1].carriedAt.gte).toEqual(new Date(SPRINT2_KEY + 7 * 86_400_000));
  });

  it("wraps up a cancelled-only sprint", async () => {
    counts({ done: 0, moved: 0, cancelled: 2 });
    await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockNotify.mock.calls[0][0].message.vars.itemDetail).toBe("0 of 0 tasks done. 2 cancelled.");
  });

  it("covers every board past the first page", async () => {
    const page = Array.from({ length: 100 }, (_, i) => activeProject({ id: `a${i}` }));
    mockPrisma.project.findMany.mockResolvedValueOnce(page).mockResolvedValueOnce([activeProject({ id: "z" })]);
    await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockPrisma.project.findMany).toHaveBeenCalledTimes(2);
    expect(mockPrisma.project.findMany.mock.calls[1][0].cursor).toEqual({ id: "a99" });
    expect(mockNotify).toHaveBeenCalledTimes(101);
  });

  it("queries both board kinds explicitly and skips anchor None", async () => {
    await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    const where = mockPrisma.project.findMany.mock.calls[0][0].where;
    expect(where.kind).toEqual({ in: ["Standard", "CoreBoard"] });
    expect(where.sprintAnchor).toEqual({ not: "None" });
  });

  it("uses the board's own weekday anchor: a Wednesday board closes the day before Wednesday", async () => {
    mockPrisma.project.findMany.mockResolvedValue([activeProject({ sprintAnchor: "Weekday", sprintWeekday: 3 })]);
    const tuesday = new Date("2026-07-14T12:00:00Z");
    const result = await runSprintLifecycle({ now: tuesday, lastSuccessAt: null, settings: {} });
    expect(result.items).toBe(0);
    const wednesday = new Date("2026-07-15T12:00:00Z");
    const hit = await runSprintLifecycle({ now: wednesday, lastSuccessAt: null, settings: {} });
    expect(hit.items).toBe(1);
    expect(mockNotify.mock.calls[0][0].message.vars.itemTitle).toBe("Sprint 2");
  });

  it("follows a meeting anchor, so a cancelled meeting extends the sprint", async () => {
    mockPrisma.project.findMany.mockResolvedValue([activeProject({ sprintAnchor: "Meeting", sprintMeetingId: "m1" })]);
    // Meetings Jul 1 and Jul 15 (Jul 8 cancelled): sprint 2 spans Jul 2-15.
    vi.mocked(loadMeetingDates).mockResolvedValue([Date.UTC(2026, 6, 1), Date.UTC(2026, 6, 15)]);
    const jul13 = await runSprintLifecycle({ now: new Date("2026-07-13T12:00:00Z"), lastSuccessAt: null, settings: {} });
    expect(jul13.items).toBe(0);
    const jul16 = await runSprintLifecycle({ now: new Date("2026-07-16T12:00:00Z"), lastSuccessAt: null, settings: {} });
    expect(jul16.items).toBe(1);
    expect(mockNotify.mock.calls[0][0].message.vars.itemTitle).toBe("Sprint 2");
    expect(mockNotify.mock.calls[0][0].message.dedupKey).toBe(`sprint-closed:p1:${Date.UTC(2026, 6, 2)}`);
  });

  it("notifies the Core team for a CoreBoard", async () => {
    mockPrisma.project.findMany.mockResolvedValue([activeProject({ kind: "CoreBoard" })]);
    await runSprintLifecycle({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(resolveProjectTeam).toHaveBeenCalledWith("p1");
    expect(mockNotify.mock.calls[0][0].recipients).toEqual([{ userId: "c1" }]);
  });
});
