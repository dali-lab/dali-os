import { beforeEach, describe, expect, it, vi } from "vitest";

const REF = Symbol("lastContactedAt");
vi.mock("~/lib/db.server", () => ({
  prisma: { task: { findMany: vi.fn(), update: vi.fn(), fields: { lastContactedAt: Symbol.for("ref") } } },
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { NOTIFICATION_COPY } from "~/email/lib/notification-copy";
import { EVENT_TYPES } from "~/lib/notification-events";
import { JOBS } from "~/jobs/registry";
import { NUDGE_BATCH, nudgeCutoff, nudgeWhere, runAlumniOutreachNudge } from "../alumni-outreach-nudge.server";

const mockTask = prisma.task as unknown as Record<string, ReturnType<typeof vi.fn>>;
const NOW = new Date("2026-12-01T12:00:00Z");
const DAY = 86_400_000;
const ctx = { now: NOW, lastSuccessAt: null, settings: {} };

const card = (over = {}) => ({
  id: "t1",
  projectId: "p1",
  lastContactedAt: new Date("2026-11-20T09:00:00Z"),
  story: { title: "Panelist" },
  alum: { firstName: "Ada", lastName: "Lovelace" },
  assignees: [{ userId: "u1" }, { userId: "u2" }],
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mockTask.findMany.mockResolvedValue([]);
});

describe("nudgeWhere", () => {
  const where = nudgeWhere(NOW, REF);

  it("covers only Asked, unarchived, owned cards on the outreach board", () => {
    expect(where.project).toEqual({ kind: "AlumniOutreach" });
    expect(where.status).toBe("InProgress");
    expect(where.archivedAt).toBeNull();
    expect(where.assignees).toEqual({ some: {} });
    expect(where.alumId).toEqual({ not: null });
  });

  it("includes a card emailed exactly 10 days ago and excludes one emailed 9 days ago", () => {
    const cutoff = where.lastContactedAt.lte.getTime();
    expect(cutoff).toBe(NOW.getTime() - 10 * DAY);
    expect(NOW.getTime() - 10 * DAY <= cutoff).toBe(true);
    expect(NOW.getTime() - 9 * DAY <= cutoff).toBe(false);
    expect(nudgeCutoff(NOW).getTime()).toBe(cutoff);
  });

  it("allows a card never nudged or nudged before its last email", () => {
    expect(where.OR).toEqual([{ nudgedAt: null }, { nudgedAt: { lt: REF } }]);
  });
});

describe("runAlumniOutreachNudge", () => {
  it("queries with the where builder, oldest first, capped at 200", async () => {
    await runAlumniOutreachNudge(ctx);
    const arg = mockTask.findMany.mock.calls[0]![0];
    expect(NUDGE_BATCH).toBe(200);
    expect(arg.take).toBe(200);
    expect(arg.orderBy).toEqual({ lastContactedAt: "asc" });
    expect(arg.where).toEqual(nudgeWhere(NOW, Symbol.for("ref")));
  });

  it("notifies every owner once per card and stamps nudgedAt", async () => {
    mockTask.findMany.mockResolvedValue([card()]);
    const out = await runAlumniOutreachNudge(ctx);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      eventType: "alumni.outreach_no_reply",
      message: {
        vars: { itemTitle: "Ada Lovelace", contextName: "Panelist" },
        link: "/core/alumni?side=task:t1",
        dedupKey: "alumni-outreach-nudge:t1:2026-11-20T09:00:00.000Z",
      },
      recipients: [{ userId: "u1" }, { userId: "u2" }],
    });
    expect(mockTask.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { nudgedAt: NOW } });
    expect(out).toEqual({ items: 1, failed: 0, errors: [] });
  });

  it("does nothing on a second run once the selection returns no cards", async () => {
    mockTask.findMany.mockResolvedValueOnce([card()]).mockResolvedValueOnce([]);
    await runAlumniOutreachNudge(ctx);
    await runAlumniOutreachNudge(ctx);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(mockTask.update).toHaveBeenCalledTimes(1);
  });

  it("leaves nudgedAt unset when the notification fails, and carries on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockTask.findMany.mockResolvedValue([card({ id: "a" }), card({ id: "b" })]);
    vi.mocked(notify).mockRejectedValueOnce(new Error("boom"));
    const out = await runAlumniOutreachNudge(ctx);
    expect(mockTask.update).toHaveBeenCalledTimes(1);
    expect(mockTask.update).toHaveBeenCalledWith({ where: { id: "b" }, data: { nudgedAt: NOW } });
    expect(out).toEqual({ items: 1, failed: 1, errors: ["card a: boom"] });
  });

  it("reports every card failing as failed with nothing sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockTask.findMany.mockResolvedValue([card({ id: "a" }), card({ id: "b" })]);
    vi.mocked(notify).mockRejectedValue(new Error("boom"));
    const out = await runAlumniOutreachNudge(ctx);
    expect(out).toMatchObject({ items: 0, failed: 2 });
  });

  it("retries with the same key when stamping nudgedAt failed, so owners are not reminded twice", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockTask.findMany.mockResolvedValue([card()]);
    mockTask.update.mockRejectedValueOnce(new Error("write failed"));
    const first = await runAlumniOutreachNudge(ctx);
    expect(first).toMatchObject({ items: 0, failed: 1 });

    await runAlumniOutreachNudge(ctx);
    const keys = vi.mocked(notify).mock.calls.map((c) => c[0].message.dedupKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it("uses a new key once the alum is emailed again", async () => {
    mockTask.findMany
      .mockResolvedValueOnce([card()])
      .mockResolvedValueOnce([card({ lastContactedAt: new Date("2026-11-25T09:00:00Z") })]);
    await runAlumniOutreachNudge(ctx);
    await runAlumniOutreachNudge(ctx);
    const keys = vi.mocked(notify).mock.calls.map((c) => c[0].message.dedupKey);
    expect(keys[0]).not.toBe(keys[1]);
  });
});

describe("registration", () => {
  it("registers a daily job that is created disabled", () => {
    const job = JOBS.find((j) => j.name === "alumni-outreach-nudge");
    expect(job?.intervalMinutes).toBe(1440);
    expect(job?.enabledByDefault).toBe(false);
  });

  it("registers the notification type with in-app and digest on and Slack off", () => {
    const def = EVENT_TYPES["alumni.outreach_no_reply"];
    expect(def.defaults).toMatchObject({ inApp: true, slackDm: false, email: "Daily" });
    expect("timeSensitive" in def && def.timeSensitive).toBeFalsy();
    expect(NOTIFICATION_COPY["alumni.outreach_no_reply"].subject).toBe(
      "{{itemTitle}} hasn't replied about {{contextName}} in 10 days.",
    );
  });
});
