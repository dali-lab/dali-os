import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getCoreAccessTermIds: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { getCoreAccessTermIds } from "~/lib/roles";
import { reminderCopy, reminderStepFor, runClassReminders } from "~/jobs/class-reminders.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;

const WINTER = { id: "t-w", code: "27W", startDate: new Date("2027-01-05T00:00:00Z") };
const at = (iso: string) => ({ now: new Date(iso), lastSuccessAt: null, settings: {} });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCoreAccessTermIds).mockResolvedValue(["t-core"]);
  db.term.findMany.mockResolvedValue([WINTER]);
  db.courseOffering.count.mockResolvedValue(10);
  db.user.findMany.mockResolvedValue([{ id: "u1" }, { id: "u2" }]);
  mockNotify.mockResolvedValue({ inApp: 2, emailed: 0, slackDmed: 0 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("reminderStepFor", () => {
  it.each([
    [8, null],
    [7, "7d"],
    [5, "7d"],
    [4, "7d"],
    [3, "3d"],
    [1, "3d"],
    [0, "start"],
    [-1, null],
  ])("%i days out is %s", (days, step) => {
    expect(reminderStepFor(days)).toBe(step);
  });
});

describe("reminderCopy", () => {
  it("writes plain copy for each step", () => {
    expect(reminderCopy(WINTER, "7d", 7)).toEqual({
      title: "Add your Winter 2027 classes",
      body: "Winter 2027 starts Jan 5. Add your classes so nobody books over them.",
    });
    expect(reminderCopy(WINTER, "3d", 3).body).toBe("Winter 2027 starts in 3 days. Add your classes so nobody books over them.");
    expect(reminderCopy(WINTER, "3d", 1).body).toBe("Winter 2027 starts in 1 day. Add your classes so nobody books over them.");
    expect(reminderCopy(WINTER, "start", 0)).toEqual({
      title: "Classes start today",
      body: "Add your Winter 2027 classes so nobody books over them.",
    });
  });
});

describe("runClassReminders", () => {
  it("sends the 7-day reminder with a per-term step key and the classes link", async () => {
    const result = await runClassReminders(at("2026-12-29T15:00:00Z"));

    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0]).toMatchObject({
      eventType: "class.add_reminder",
      message: {
        title: "Add your Winter 2027 classes",
        link: "/calendar?settings=classes",
        termId: "t-w",
        dedupKey: "class-add-reminder:t-w:7d",
      },
      recipients: [{ userId: "u1" }, { userId: "u2" }],
    });
    expect(result).toMatchObject({ items: 2, failed: 0 });
  });

  it("sends the 3-day and start-day steps", async () => {
    await runClassReminders(at("2027-01-02T15:00:00Z"));
    expect(mockNotify.mock.calls[0][0].message).toMatchObject({ dedupKey: "class-add-reminder:t-w:3d" });
    await runClassReminders(at("2027-01-05T15:00:00Z"));
    expect(mockNotify.mock.calls[1][0].message).toMatchObject({ title: "Classes start today", dedupKey: "class-add-reminder:t-w:start" });
  });

  it("counts calendar days in New York, not UTC", async () => {
    await runClassReminders(at("2027-01-05T03:00:00Z"));
    expect(mockNotify.mock.calls[0][0].message.dedupKey).toBe("class-add-reminder:t-w:3d");
  });

  it("after a missed day sends only the latest step that is due", async () => {
    await runClassReminders(at("2027-01-03T15:00:00Z"));
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].message.dedupKey).toBe("class-add-reminder:t-w:3d");
  });

  it("sends nothing outside the window or after the term started", async () => {
    await runClassReminders(at("2026-12-20T15:00:00Z"));
    await runClassReminders(at("2027-01-06T15:00:00Z"));
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("sends nothing for a term with no synced timetable", async () => {
    db.courseOffering.count.mockResolvedValue(0);
    const result = await runClassReminders(at("2026-12-29T15:00:00Z"));
    expect(mockNotify).not.toHaveBeenCalled();
    expect(db.courseOffering.count).toHaveBeenCalledWith({ where: { termId: "t-w", level: { not: null } } });
    expect(result.note).toBe("no reminders due");
  });

  it("only picks members with no class and no opt-out for the term, Core and Admin alumni included", async () => {
    await runClassReminders(at("2026-12-29T15:00:00Z"));
    const where = db.user.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      daliMember: { isNot: null },
      memberClasses: { none: { termId: "t-w" } },
      classTermOptOuts: { none: { termId: "t-w" } },
    });
    expect(JSON.stringify(where.OR)).toContain('"membershipStatus":"Active"');
    expect(where.OR[1]).toEqual({
      membershipStatus: "Alumni",
      OR: [{ adminMembership: { isNot: null } }, { coreAssignments: { some: { termId: { in: ["t-core"] } } } }],
    });
  });

  it("sends nobody when every member already has classes or opted out", async () => {
    db.user.findMany.mockResolvedValue([]);
    await runClassReminders(at("2026-12-29T15:00:00Z"));
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("reports a failed send without hiding it", async () => {
    mockNotify.mockRejectedValue(new Error("notify down"));
    const result = await runClassReminders(at("2026-12-29T15:00:00Z"));
    expect(result).toMatchObject({ items: 0, failed: 1, errors: ["term 27W 7d reminders: notify down"] });
  });
});
