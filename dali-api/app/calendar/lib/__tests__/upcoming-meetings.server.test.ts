import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    scheduledMeeting: { findMany: vi.fn() },
    page: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));
vi.mock("~/lib/pageAccess.server", async () => {
  const actual = await vi.importActual<typeof import("~/lib/pageAccess.server")>("~/lib/pageAccess.server");
  return { ...actual, getPageAccessBulk: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { UPCOMING_LIMIT, loadProjectMeetings, loadUpcomingMeetings } from "~/calendar/lib/upcoming-meetings.server";

const m = prisma as any;
const NOW = new Date("2026-10-13T12:00:00Z");
const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000);

const notebook = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: "Notebook",
  parentPageId: null,
  workspaceType: "Lab",
  workspaceId: null,
  archivedAt: null,
  createdById: "someone",
  ...extra,
});

const meeting = (notebookId: string, extra: Record<string, unknown> = {}) => ({
  id: `m-${notebookId}`,
  title: `Meeting ${notebookId}`,
  selectedAt: hours(2),
  durationMinutes: 30,
  recurrenceRule: null,
  exceptions: [],
  notebook: notebook(notebookId),
  ...extra,
});

function allow(denied: string[] = []) {
  (getPageAccessBulk as any).mockImplementation(async (_u: string, pages: { id: string }[]) =>
    new Map(pages.map((p) => [p.id, { canView: !denied.includes(p.id) }])),
  );
}

const stub = (meetings: any[] = []) => m.scheduledMeeting.findMany.mockResolvedValue(meetings);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  allow();
});
afterEach(() => vi.useRealTimers());

it("shows three meetings, the same as the collapsed Favorites list", () => {
  expect(UPCOMING_LIMIT).toBe(3);
});

describe("loadUpcomingMeetings", () => {
  it("returns a one-off meeting inside the window, linking to its notes", async () => {
    stub([meeting("n1")]);
    expect(await loadUpcomingMeetings("u1")).toEqual([
      {
        meetingId: "m-n1",
        title: "Meeting n1",
        startsAt: hours(2).toISOString(),
        endsAt: hours(2.5).toISOString(),
        href: "/documents/n1",
      },
    ]);
  });

  it("links notes that live on a whiteboard or slides to their own viewer", async () => {
    stub([
      meeting("w", { notebook: notebook("w", { kind: "Whiteboard" }), selectedAt: hours(1) }),
      meeting("s", { notebook: notebook("s", { kind: "Slides" }), selectedAt: hours(2) }),
    ]);
    expect((await loadUpcomingMeetings("u1")).map((u) => u.href)).toEqual(["/whiteboard/w", "/slides/s"]);
  });

  it("keeps a meeting that has started until it ends", async () => {
    stub([meeting("n1", { selectedAt: hours(-0.25) })]);
    const [running] = await loadUpcomingMeetings("u1");
    expect(running.startsAt).toBe(hours(-0.25).toISOString());
    expect(running.endsAt).toBe(hours(0.25).toISOString());
  });

  it("drops a meeting the moment it ends", async () => {
    stub([meeting("n1", { selectedAt: hours(-0.5) })]);
    expect(await loadUpcomingMeetings("u1")).toEqual([]);
  });

  it("uses an occurrence's overridden length for its end", async () => {
    stub([
      meeting("n1", {
        selectedAt: hours(-1),
        exceptions: [{ originalStart: hours(-1), overrideStart: null, overrideDurationMin: 120, cancelled: false }],
      }),
    ]);
    expect((await loadUpcomingMeetings("u1"))[0].endsAt).toBe(hours(1).toISOString());
  });

  it("shows a series' running occurrence ahead of its next one, then moves on when it ends", async () => {
    stub([meeting("n1", { selectedAt: hours(-48.25), recurrenceRule: "FREQ=DAILY" })]);
    expect((await loadUpcomingMeetings("u1"))[0].startsAt).toBe(hours(-0.25).toISOString());

    vi.setSystemTime(hours(1));
    expect((await loadUpcomingMeetings("u1"))[0].startsAt).toBe(hours(23.75).toISOString());
  });

  it("sorts a running meeting ahead of ones that have not started", async () => {
    stub([meeting("soon", { selectedAt: hours(1) }), meeting("running", { selectedAt: hours(-0.25) })]);
    expect((await loadUpcomingMeetings("u1")).map((u) => u.meetingId)).toEqual(["m-running", "m-soon"]);
  });

  it("skips one-offs that start after the 7 day window or have already ended", async () => {
    stub([
      meeting("late", { selectedAt: new Date(NOW.getTime() + 8 * 86_400_000) }),
      meeting("past", { selectedAt: hours(-3) }),
      meeting("edge", { selectedAt: new Date(NOW.getTime() + 6.9 * 86_400_000) }),
    ]);
    expect((await loadUpcomingMeetings("u1")).map((u) => u.meetingId)).toEqual(["m-edge"]);
  });

  it("lists a series once when it has two occurrences in the window", async () => {
    stub([
      meeting("n1", {
        selectedAt: new Date(NOW.getTime() - 14 * 86_400_000 + 3 * 3_600_000),
        recurrenceRule: "FREQ=DAILY;INTERVAL=3",
      }),
    ]);
    const upcoming = await loadUpcomingMeetings("u1");
    expect(upcoming).toHaveLength(1);
    const at = new Date(upcoming[0].startsAt).getTime();
    expect(at).toBeGreaterThanOrEqual(NOW.getTime());
    expect(at).toBeLessThan(NOW.getTime() + 3 * 86_400_000);
  });

  it("lists one row per meeting even when two meetings share a notebook", async () => {
    stub([
      meeting("n1", { id: "later", title: "Later", selectedAt: hours(30) }),
      meeting("n1", { id: "sooner", title: "Sooner", selectedAt: hours(5) }),
    ]);
    expect((await loadUpcomingMeetings("u1")).map((u) => [u.meetingId, u.title, u.href])).toEqual([
      ["sooner", "Sooner", "/documents/n1"],
      ["later", "Later", "/documents/n1"],
    ]);
  });

  it("picks the soonest occurrence of a series", async () => {
    stub([meeting("n1", { selectedAt: hours(2), recurrenceRule: "FREQ=DAILY" })]);
    expect((await loadUpcomingMeetings("u1"))[0].startsAt).toBe(hours(2).toISOString());
  });

  it("skips a cancelled occurrence and moves on to the next one", async () => {
    const first = hours(2);
    stub([
      meeting("n1", {
        selectedAt: first,
        recurrenceRule: "FREQ=DAILY",
        exceptions: [{ originalStart: first, overrideStart: null, overrideDurationMin: null, cancelled: true }],
      }),
    ]);
    expect((await loadUpcomingMeetings("u1"))[0].startsAt).toBe(hours(26).toISOString());
  });

  it("follows an override that moves the occurrence", async () => {
    stub([
      meeting("n1", {
        selectedAt: hours(2),
        exceptions: [{ originalStart: hours(2), overrideStart: hours(10), overrideDurationMin: null, cancelled: false }],
      }),
    ]);
    expect((await loadUpcomingMeetings("u1"))[0].startsAt).toBe(hours(10).toISOString());
  });

  it("orders meetings soonest first and caps at the limit", async () => {
    stub(Array.from({ length: 12 }, (_, i) => meeting(`n${i}`, { selectedAt: hours(60 - i) })));
    const upcoming = await loadUpcomingMeetings("u1");
    expect(upcoming.map((u) => u.meetingId)).toEqual(["m-n11", "m-n10", "m-n9"]);
  });

  it("caps after dropping meetings whose notes the viewer cannot open", async () => {
    allow(["n0", "n2"]);
    stub(Array.from({ length: 6 }, (_, i) => meeting(`n${i}`, { selectedAt: hours(i + 1) })));
    expect((await loadUpcomingMeetings("u1")).map((u) => u.meetingId)).toEqual(["m-n1", "m-n3", "m-n4"]);
  });

  it("checks access once for every notebook", async () => {
    stub([meeting("a"), meeting("b", { selectedAt: hours(3) })]);
    await loadUpcomingMeetings("u1");
    expect(getPageAccessBulk).toHaveBeenCalledTimes(1);
    expect((getPageAccessBulk as any).mock.calls[0][1].map((p: { id: string }) => p.id).sort()).toEqual(["a", "b"]);
  });

  it("returns nothing when the viewer has no meetings", async () => {
    stub([]);
    expect(await loadUpcomingMeetings("u1")).toEqual([]);
  });

  it("queries confirmed meetings with a notebook where the viewer organizes or participates", async () => {
    stub();
    await loadUpcomingMeetings("u1");
    const { where } = m.scheduledMeeting.findMany.mock.calls[0][0];
    expect(where).toMatchObject({ notebookId: { not: null }, status: "Confirmed" });
    expect(where.AND).toEqual([{ OR: [{ organizerId: "u1" }, { participantUserIds: { has: "u1" } }] }]);
  });

  it("scopes to the viewer's own meetings even for Core, with no Core-wide branch", async () => {
    stub();
    await loadUpcomingMeetings("core-user");
    const { where } = m.scheduledMeeting.findMany.mock.calls[0][0];
    expect(where.AND).toEqual([{ OR: [{ organizerId: "core-user" }, { participantUserIds: { has: "core-user" } }] }]);
  });
});

describe("loadProjectMeetings", () => {
  const row = (extra: Record<string, unknown> = {}) => ({
    id: "m1",
    title: "Sensitive planning",
    meetingType: "Team",
    organizerId: "lead",
    participantUserIds: ["guest"],
    location: null,
    meetingUrl: "https://zoom.us/j/1",
    videoProvider: "Zoom",
    rooms: [],
    selectedAt: hours(2),
    durationMinutes: 60,
    recurrenceRule: "FREQ=WEEKLY",
    exceptions: [],
    ...extra,
  });
  const run = (viewer: { userId: string; onTeam: boolean }) => loadProjectMeetings({ projectId: "p1", viewer, now: NOW });
  const team = () => run({ userId: "u1", onTeam: true });
  const outsider = () => run({ userId: "u9", onTeam: false });

  beforeEach(() => m.page.findMany.mockResolvedValue([]));

  it("gives the team the meeting, its place, video link and notes", async () => {
    stub([row()]);
    m.page.findMany.mockResolvedValue([{ ...notebook("n1", { kind: "FreeForm" }), meetingNoteId: "m1" }]);
    expect(await team()).toEqual([
      {
        key: "m1",
        title: "Sensitive planning",
        isPartner: false,
        startsAt: hours(2).toISOString(),
        endsAt: hours(3).toISOString(),
        weekly: true,
        place: "Zoom",
        href: expect.stringContaining("/calendar/meeting/m1"),
        joinUrl: "https://zoom.us/j/1",
        notesHref: "/documents/n1",
      },
    ]);
  });

  it("leaves out notes the viewer can't open", async () => {
    stub([row()]);
    m.page.findMany.mockResolvedValue([{ ...notebook("n1"), meetingNoteId: "m1" }]);
    allow(["n1"]);
    expect((await team())[0]!.notesHref).toBeNull();
  });

  it("gives everyone else only the day and time of the regular team and partner meetings", async () => {
    stub([
      row({ rooms: [{ name: "Sudikoff 006" }] }),
      row({ id: "m2", meetingType: "Partner", selectedAt: hours(3) }),
      row({ id: "m3", meetingType: "Other" }),
      row({ id: "m4", meetingType: null }),
      row({ id: "m5", recurrenceRule: null }),
    ]);
    const shown = await outsider();
    const hidden = { place: null, href: null, joinUrl: null, notesHref: null };
    expect(shown).toMatchObject([
      { title: "Team meeting", ...hidden },
      { title: "Partner meeting", isPartner: true, ...hidden },
    ]);
    expect(JSON.stringify(shown)).not.toMatch(/m1|m2|Sensitive|zoom|Sudikoff/i);
    expect(m.page.findMany).not.toHaveBeenCalled();
  });

  it.each(["lead", "guest"])("gives the whole meeting to someone invited from outside the team (%s)", async (userId) => {
    stub([row({ meetingType: "Other", recurrenceRule: null })]);
    expect(await run({ userId, onTeam: false })).toMatchObject([{ title: "Sensitive planning", joinUrl: "https://zoom.us/j/1" }]);
  });

  it("says where a meeting is by its room, then a typed place, then the video service, never a link", async () => {
    const place = async (extra: Record<string, unknown>) => {
      stub([row(extra)]);
      return (await team())[0]!.place;
    };
    expect(await place({ rooms: [{ name: "Room 1" }], location: "Cafe" })).toBe("Room 1");
    expect(await place({ location: "Cafe" })).toBe("Cafe");
    expect(await place({ location: "https://zoom.us/j/1", videoProvider: "GoogleMeet" })).toBe("Google Meet");
    expect(await place({ location: "https://example.org", videoProvider: "Manual" })).toBeNull();
  });

  it("only links to web addresses", async () => {
    stub([row({ meetingUrl: "javascript:alert(1)" })]);
    expect((await team())[0]!.joinUrl).toBeNull();
  });

  it.each([
    ["FREQ=WEEKLY;BYDAY=TU", true],
    ["FREQ=WEEKLY;INTERVAL=2", false],
    ["FREQ=WEEKLY;BYDAY=TU,TH", false],
    ["FREQ=DAILY", false],
    [null, false],
  ])("reads %s as weekly: %s", async (recurrenceRule, weekly) => {
    stub([row({ recurrenceRule })]);
    expect((await team())[0]!.weekly).toBe(weekly);
  });

  it("doesn't call a moved occurrence weekly", async () => {
    stub([row({ exceptions: [{ originalStart: hours(2), overrideStart: hours(5), overrideDurationMin: null, cancelled: false }] })]);
    expect(await team()).toMatchObject([{ startsAt: hours(5).toISOString(), weekly: false }]);
  });
});
