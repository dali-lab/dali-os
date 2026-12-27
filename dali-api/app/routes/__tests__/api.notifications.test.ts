import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/tasks.server", async (importOriginal) => ({
  // SELF_CLEARING_FORM_TODO stays real — the mark-all-read test asserts the
  // exact predicate the endpoint excludes.
  SELF_CLEARING_FORM_TODO: (
    await importOriginal<typeof import("~/lib/tasks.server")>()
  ).SELF_CLEARING_FORM_TODO,
  listOpenTasksPage: vi.fn(),
  listMyProjectTasksPage: vi.fn(),
  openTasksTotal: vi.fn(),
  generalTasksTotal: vi.fn(),
  projectTasksTotal: vi.fn(),
  listNotificationHistory: vi.fn(),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(async () => ({})) }));
vi.mock("~/lib/notifications.server", async (importOriginal) => ({
  // annotateDesktopFeed stays real — the legacy-payload test covers the
  // desktop/urgent derivation it adds.
  ...(await importOriginal<typeof import("~/lib/notifications.server")>()),
  listMyNotifications: vi.fn(),
  listRetiredMeetingPingIds: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import {
  listOpenTasksPage,
  listMyProjectTasksPage,
  openTasksTotal,
  generalTasksTotal,
  projectTasksTotal,
  listNotificationHistory,
  SELF_CLEARING_FORM_TODO,
} from "~/lib/tasks.server";
import {
  listMyNotifications,
  listRetiredMeetingPingIds,
} from "~/lib/notifications.server";
import { loader, action } from "~/routes/api.notifications";

const USER_ID = "user-1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID, email: "u@x.com", type: "user" },
  } as any);
  vi.mocked(listMyNotifications).mockResolvedValue({
    items: [
      { id: "i1", eventType: "meeting.reminder" },
      { id: "i2", eventType: "task.comment" },
    ],
    unreadCount: 2,
  } as any);
  vi.mocked(listOpenTasksPage).mockResolvedValue({
    items: [{ id: "t1", title: "Do it", link: "/x" }],
    nextCursor: null,
  } as any);
  vi.mocked(openTasksTotal).mockResolvedValue(1);
  vi.mocked(generalTasksTotal).mockResolvedValue(1);
  vi.mocked(projectTasksTotal).mockResolvedValue(1);
  vi.mocked(listRetiredMeetingPingIds).mockResolvedValue(["stale-1"]);
  vi.mocked(listMyProjectTasksPage).mockResolvedValue({ items: [{ id: "w1" }], nextCursor: null } as any);
  vi.mocked(listNotificationHistory).mockResolvedValue({
    items: [{ id: "h1" }],
    nextCursor: null,
    counts: { open: 1, cleared: 4 },
  } as any);
});

function req(query = "") {
  return new Request(`http://localhost/api/notifications${query}`);
}

describe("GET /api/notifications", () => {
  it("returns the legacy payload when no history params are present", async () => {
    const res = await loader({ request: req() } as any);
    const json = await res.json();
    expect(json).toEqual({
      // meeting.reminder is timeSensitive in the registry; both banner by
      // default (no preference rows in the mock).
      items: [
        { id: "i1", eventType: "meeting.reminder", desktop: true, urgent: true, recordPrompt: null },
        { id: "i2", eventType: "task.comment", desktop: true, urgent: false, recordPrompt: null },
      ],
      unreadCount: 2,
      taskCount: 1,
      generalTaskCount: 1,
      tasks: [{ id: "t1", title: "Do it", link: "/x" }],
      // Stale-unread rows the feed hid: the desktop shell retires the banners
      // it already delivered for them.
      retiredIds: ["stale-1"],
      // Assigned project tasks ride along, outside taskCount.
      projectTasks: [{ id: "w1" }],
      projectTaskCount: 1,
    });
    expect(listNotificationHistory).not.toHaveBeenCalled();
  });

  it("omits the meeting id on attendance notifications so desktop banners show no RSVP buttons", async () => {
    const attendanceTypes = [
      "meeting.check_in_closed",
      "meeting.attendance_wrap_up",
      "meeting.attendance_not_taken",
      "meeting.marked_absent",
      "meeting.excuse_requested",
      "meeting.excuse_decided",
    ];
    vi.mocked(listMyNotifications).mockResolvedValue({
      items: [
        ...attendanceTypes.map((eventType, i) => ({
          id: `a${i}`,
          eventType,
          scheduledMeetingId: "m1",
          occurrenceStart: null,
          link: "/calendar/meeting/m1",
        })),
        { id: "inv", eventType: "meeting.invite", scheduledMeetingId: "m1", occurrenceStart: null },
      ],
      unreadCount: 7,
    } as any);
    const json = await (await loader({ request: req() } as any)).json();
    const byId = new Map(json.items.map((i: any) => [i.id, i]));
    attendanceTypes.forEach((_, i) => {
      const item = byId.get(`a${i}`) as any;
      expect(item.scheduledMeetingId).toBeNull();
      expect(item.link).toBe("/calendar/meeting/m1");
    });
    expect((byId.get("inv") as any).scheduledMeetingId).toBe("m1");
  });

  it("keeps assigned project tasks out of taskCount", async () => {
    const json = await (await loader({ request: req() } as any)).json();
    expect(json.projectTasks).toEqual([{ id: "w1" }]);
    expect(json.taskCount).toBe(1);
  });

  it("reports the true task count, not the length of the page it returns", async () => {
    vi.mocked(openTasksTotal).mockResolvedValue(120);
    vi.mocked(generalTasksTotal).mockResolvedValue(40);
    vi.mocked(projectTasksTotal).mockResolvedValue(75);
    const json = await (await loader({ request: req() } as any)).json();
    expect(json.tasks).toHaveLength(1);
    expect(json.taskCount).toBe(120);
    expect(json.generalTaskCount).toBe(40);
    expect(json.projectTaskCount).toBe(75);
  });

  it("returns the history payload when a history param is present", async () => {
    const res = await loader({ request: req("?status=cleared") } as any);
    const json = await res.json();
    expect(json).toEqual({
      items: [{ id: "h1" }],
      nextCursor: null,
      counts: { open: 1, cleared: 4 },
    });
    expect(listNotificationHistory).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ status: "cleared" }),
    );
    expect(listOpenTasksPage).not.toHaveBeenCalled();
  });

  it("parses a JSON cursor param", async () => {
    const cursor = JSON.stringify({ createdAt: "2026-05-20T10:00:00.000Z", id: "a" });
    await loader({
      request: req(`?cursor=${encodeURIComponent(cursor)}`),
    } as any);
    expect(listNotificationHistory).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        cursor: { createdAt: "2026-05-20T10:00:00.000Z", id: "a" },
      }),
    );
  });

  it("falls back to first page on a malformed cursor", async () => {
    await loader({ request: req("?cursor=not-json") } as any);
    expect(listNotificationHistory).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ cursor: null }),
    );
  });
});

describe("POST /api/notifications (mark all read)", () => {
  it("leaves self-clearing rows — invites, onboarding, form todos — unread", async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 3 });
    (prisma as any).notification = { updateMany };
    const res = await action({
      request: new Request("http://localhost/api/notifications", {
        method: "POST",
      }),
    } as any);
    expect(res.status).toBe(200);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        recipientUserId: USER_ID,
        readAt: null,
        NOT: [
          { kind: "MeetingInvite", scheduledMeetingId: { not: null } },
          { eventType: expect.any(String) },
          SELF_CLEARING_FORM_TODO,
        ],
      },
      data: { readAt: expect.any(Date) },
    });
  });
});
