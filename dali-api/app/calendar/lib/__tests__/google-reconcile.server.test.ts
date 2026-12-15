import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  prisma: {
    scheduledMeeting: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), count: vi.fn() },
    googleReconcileLog: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    user: { findMany: vi.fn() },
    page: { findMany: vi.fn() },
    timeEntry: { findMany: vi.fn() },
    meetingRecording: { findMany: vi.fn() },
    meetingAttendance: { findMany: vi.fn() },
    meetingReminderLog: { count: vi.fn() },
    roomBooking: { findMany: vi.fn() },
  },
  flag: vi.fn(),
  notify: vi.fn(),
  apply: vi.fn(),
  read: vi.fn(),
  discover: vi.fn(),
  list: vi.fn(),
  shares: vi.fn(),
  roster: vi.fn(),
  patch: vi.fn(),
  retime: vi.fn(),
  release: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: h.prisma }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabledForEveryone: h.flag }));
vi.mock("~/lib/notify.server", () => ({ notify: h.notify }));
vi.mock("~/calendar/lib/meeting-shares.server", () => ({ syncMeetingShares: h.shares }));
vi.mock("~/calendar/lib/meeting-roster.server", () => ({ ensureOccurrenceRoster: h.roster }));
vi.mock("~/calendar/lib/due-meetings.server", () => ({ listMeetingsWithOccurrenceIn: h.list }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({ patchGoogleCalendarEvent: h.patch }));
vi.mock("~/rooms/lib/rooms.server", () => ({ retimeEventRoomBookings: h.retime, releaseEventRoomBookings: h.release }));
vi.mock("~/rooms/lib/continuation-holds.server", () => ({ moveHoldsAfterCommit: vi.fn() }));
vi.mock("~/calendar/lib/google-reconcile-apply.server", () => ({ applyGoogleReconcile: h.apply }));
vi.mock("~/calendar/lib/google-reconcile-read.server", () => ({
  WINDOW_BEFORE_MS: 86_400_000,
  WINDOW_AFTER_MS: 21 * 86_400_000,
  readGoogleForMeeting: h.read,
  discoverCalendarChanges: h.discover,
}));

import {
  reconcileAfterResponse,
  reconcileBeforeSend,
  reconcileForPageLoad,
  reconcileMeeting,
  runGoogleMeetingSync,
} from "~/calendar/lib/google-reconcile.server";

const NOW = new Date("2026-10-14T16:00:00Z");
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

const row = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  title: "Weekly sync",
  organizerId: "u-org",
  participantUserIds: [],
  externalEventId: "evt1",
  iCalUID: "evt1@google.com",
  organizerCalendarLinkId: "l1",
  organizerCalendarId: null,
  googleOrganizerEmail: null,
  googleEventOrigin: "Tracked",
  googleReadAt: null,
  status: "Confirmed",
  cancelReason: null,
  ...over,
});

const applied = (over: Record<string, unknown> = {}) => ({
  changes: [],
  notices: [],
  skipped: [],
  moved: [],
  cancelledOccurrences: [],
  seriesMoved: null,
  cancelledMeeting: false,
  addedUserIds: [],
  changedShares: [],
  externalEventId: "evt1",
  organizerId: "u-org",
  recurring: true,
  meetingId: "m1",
  holdMoves: [],
  ...over,
});

const okRead = { result: { ok: true, organizerCopy: null, otherCopies: [], organizerState: "read", splits: [] }, error: null, revokedLinks: [] };

beforeEach(() => {
  vi.resetAllMocks();
  h.flag.mockResolvedValue(true);
  h.read.mockResolvedValue(okRead);
  h.apply.mockResolvedValue(applied());
  h.prisma.user.findMany.mockResolvedValue([]);
  for (const m of [h.prisma.page, h.prisma.timeEntry, h.prisma.meetingRecording, h.prisma.meetingAttendance]) m.findMany.mockResolvedValue([]);
  h.prisma.scheduledMeeting.findMany.mockResolvedValue([]);
  h.prisma.googleReconcileLog.findMany.mockResolvedValue([]);
  h.prisma.googleReconcileLog.findFirst.mockResolvedValue(null);
  h.prisma.roomBooking.findMany.mockResolvedValue([]);
  h.discover.mockResolvedValue({ dirtyKeys: new Set(), splits: [], errors: [], commit: vi.fn() });
  h.list.mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

describe("reconcileMeeting", () => {
  it("skips a meeting with no Google event and a cancelled one that is not waiting to heal", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValueOnce(row({ externalEventId: null }));
    expect(await reconcileMeeting("m1")).toEqual({ status: "skipped", changes: 0 });
    h.prisma.scheduledMeeting.findUnique.mockResolvedValueOnce(row({ status: "Cancelled", cancelReason: "Stopped" }));
    expect(await reconcileMeeting("m1")).toEqual({ status: "skipped", changes: 0 });
    expect(h.read).not.toHaveBeenCalled();
  });

  it("reads a cancelled row that Google deleted, so a false cancel can heal", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row({ status: "Cancelled", cancelReason: "DeletedInGoogle" }));
    await reconcileMeeting("m1");
    expect(h.read).toHaveBeenCalled();
  });

  it("passes the read failure to the applier so the count climbs, and reports unreadable", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row());
    h.read.mockResolvedValue({ result: { ok: false, error: "boom" }, error: "boom", revokedLinks: [] });
    expect(await reconcileMeeting("m1")).toMatchObject({ status: "unreadable" });
    expect(h.apply.mock.calls[0]![0]).toMatchObject({ readStatus: { error: "boom" } });
  });

  it("remembers a revoked link for the rest of the tick", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row());
    h.read.mockResolvedValue({ ...okRead, revokedLinks: ["l9"] });
    const revoked = new Set<string>();
    await reconcileMeeting("m1", { revoked });
    expect(revoked.has("l9")).toBe(true);
  });

  it("tells the organizer after the commit, and only once inside a week", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row());
    h.apply.mockResolvedValue(applied({ notices: ["cancelled_in_google"] }));

    await reconcileMeeting("m1");
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "meeting.cancelled_in_google", recipients: [{ userId: "u-org" }] }),
    );
    expect(h.prisma.googleReconcileLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ kind: "notice.cancelled_in_google" }) });

    h.notify.mockClear();
    h.prisma.googleReconcileLog.findFirst.mockResolvedValue({ id: "earlier" });
    await reconcileMeeting("m1");
    expect(h.notify).not.toHaveBeenCalled();
  });

  it("syncs notebook shares for changed meetings after the transaction", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row());
    h.apply.mockResolvedValue(applied({ changedShares: ["m1", "m2", "m1"] }));
    await reconcileMeeting("m1");
    expect(h.shares.mock.calls.map((c) => c[0]).sort()).toEqual(["m1", "m2"]);
  });

  it("moves a room hold with a moved occurrence and releases it for a cancelled one", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row());
    h.prisma.roomBooking.findMany.mockResolvedValue([{ userId: "u-org" }]);
    const start = new Date("2026-10-21T18:00:00Z");
    h.apply.mockResolvedValue(
      applied({
        moved: [{ originalStart: new Date("2026-10-20T14:00:00Z"), start, end: new Date(start.getTime() + 3_600_000) }],
        cancelledOccurrences: [new Date("2026-10-27T14:00:00Z")],
      }),
    );

    await reconcileMeeting("m1");

    expect(h.retime).toHaveBeenCalledWith(expect.objectContaining({ userId: "u-org", sourceEventId: "evt1", scope: "this", start }));
    expect(h.release).toHaveBeenCalledWith("u-org", "evt1", { scope: "this", occurrenceStart: new Date("2026-10-27T14:00:00Z") });
  });

  it("keeps going when a room hold cannot follow", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row());
    h.prisma.roomBooking.findMany.mockResolvedValue([{ userId: "u-org" }]);
    h.retime.mockRejectedValue(new Error("conflict"));
    h.apply.mockResolvedValue(applied({ seriesMoved: { start: NOW, end: NOW } }));
    await expect(reconcileMeeting("m1")).resolves.toMatchObject({ status: "applied" });
  });
});

describe("reconcileForPageLoad", () => {
  it("does nothing while the flag is off or the last read is fresh", async () => {
    h.flag.mockResolvedValue(false);
    await reconcileForPageLoad("m1");
    h.flag.mockResolvedValue(true);
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue({ googleReadAt: minutesAgo(1), externalEventId: "evt1" });
    await reconcileForPageLoad("m1");
    expect(h.read).not.toHaveBeenCalled();
  });

  it("reconciles a stale meeting before the page renders", async () => {
    h.prisma.scheduledMeeting.findUnique
      .mockResolvedValueOnce({ googleReadAt: minutesAgo(30), externalEventId: "evt1" })
      .mockResolvedValue(row());
    await reconcileForPageLoad("m1");
    expect(h.read).toHaveBeenCalledTimes(1);
  });

  it("stops waiting after 1.5 seconds and lets the page render from the database", async () => {
    vi.useFakeTimers();
    h.prisma.scheduledMeeting.findUnique
      .mockResolvedValueOnce({ googleReadAt: null, externalEventId: "evt1" })
      .mockResolvedValue(row());
    h.read.mockReturnValue(new Promise(() => {}));

    let done = false;
    const p = reconcileForPageLoad("m1").then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1_499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await p;
    expect(done).toBe(true);
  });

  it("swallows an error", async () => {
    h.prisma.scheduledMeeting.findUnique.mockRejectedValue(new Error("db"));
    await expect(reconcileForPageLoad("m1")).resolves.toBeUndefined();
  });
});

describe("reconcileBeforeSend", () => {
  it("does not read Google when nobody is waiting on the message", async () => {
    expect(await reconcileBeforeSend("m1", false)).toBe(false);
    expect(h.prisma.scheduledMeeting.findUnique).not.toHaveBeenCalled();
  });

  it("does not read when the last read is recent, or when the flag is off", async () => {
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue({ googleReadAt: minutesAgo(2), externalEventId: "evt1" });
    expect(await reconcileBeforeSend("m1", true)).toBe(false);
    h.flag.mockResolvedValue(false);
    expect(await reconcileBeforeSend("m1", true)).toBe(false);
    expect(h.read).not.toHaveBeenCalled();
  });

  it("reads a stale meeting and says whether it got through", async () => {
    h.prisma.scheduledMeeting.findUnique
      .mockResolvedValueOnce({ googleReadAt: minutesAgo(30), externalEventId: "evt1" })
      .mockResolvedValue(row());
    expect(await reconcileBeforeSend("m1", true)).toBe(true);
  });

  it("reports unreachable Google so the caller sends on database state", async () => {
    h.prisma.scheduledMeeting.findUnique
      .mockResolvedValueOnce({ googleReadAt: null, externalEventId: "evt1" })
      .mockResolvedValue(row());
    h.read.mockResolvedValue({ result: { ok: false, error: "x" }, error: "x", revokedLinks: [] });
    expect(await reconcileBeforeSend("m1", true)).toBe(false);
    h.prisma.scheduledMeeting.findUnique.mockRejectedValue(new Error("db"));
    expect(await reconcileBeforeSend("m1", true)).toBe(false);
  });
});

describe("reconcileAfterResponse", () => {
  const settle = () => new Promise((r) => setTimeout(r, 10));

  it("reads only the stale meetings, at most ten, without blocking the caller", async () => {
    h.prisma.scheduledMeeting.findMany.mockResolvedValueOnce([
      { id: "a", googleReadAt: null },
      { id: "b", googleReadAt: minutesAgo(1) },
    ]);
    h.prisma.scheduledMeeting.findUnique.mockResolvedValue(row());

    reconcileAfterResponse(Array.from({ length: 15 }, (_, i) => `m${i}`));
    await settle();

    expect(h.prisma.scheduledMeeting.findMany.mock.calls[0]![0].where.id.in).toHaveLength(10);
    expect(h.read).toHaveBeenCalledTimes(1);
  });

  it("does nothing for an empty list or with the flag off", async () => {
    reconcileAfterResponse([]);
    h.flag.mockResolvedValue(false);
    reconcileAfterResponse(["a"]);
    await settle();
    expect(h.prisma.scheduledMeeting.findMany).not.toHaveBeenCalled();
  });
});

describe("runGoogleMeetingSync", () => {
  const ctx = { now: NOW, lastSuccessAt: null, settings: { maxMeetings: 2 } };
  const meetingRow = (id: string, ext: string, readMinutesAgo: number | null) => ({
    id,
    externalEventId: ext,
    iCalUID: `${ext}@google.com`,
    googleReadAt: readMinutesAgo === null ? null : new Date(NOW.getTime() - readMinutesAgo * 60_000),
    organizerCalendarLinkId: `link-${id}`,
    organizerCalendarId: null,
  });

  beforeEach(() => {
    h.prisma.scheduledMeeting.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => row({ id: where.id }));
  });

  it("counts a meeting Google could not read as failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.list.mockResolvedValue([meetingRow("a", "ea", null), meetingRow("b", "eb", null)]);
    h.read.mockResolvedValueOnce({ result: { ok: false, error: "rate limited" }, error: "rate limited", revokedLinks: [] });
    const res = await runGoogleMeetingSync(ctx);
    expect(res).toMatchObject({ items: 1, failed: 1, errors: ["meeting a: rate limited"], note: "1 read, 0 changes, 0 pushed" });
  });

  it("counts a calendar Google refused to list as failed, and notes links that need reconnecting", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    h.discover.mockResolvedValue({
      dirtyKeys: new Set(),
      splits: [],
      errors: [
        { linkId: "l1", calendarId: "primary", error: Object.assign(new Error("Google 500"), { kind: "failed" }) },
        { linkId: "l2", calendarId: "primary", error: Object.assign(new Error("invalid_grant"), { kind: "revoked" }) },
      ],
      commit: vi.fn(),
    });
    const res = await runGoogleMeetingSync(ctx);
    expect(res).toMatchObject({
      items: 0,
      failed: 1,
      errors: ["calendar l1/primary: Google 500"],
      note: "0 read, 0 changes, 0 pushed; 1 calendar link(s) need reconnecting",
    });
  });

  it("reports a clean run with no failures", async () => {
    h.list.mockResolvedValue([meetingRow("a", "ea", null)]);
    expect(await runGoogleMeetingSync(ctx)).toEqual({ items: 1, failed: 0, errors: [], note: "1 read, 0 changes, 0 pushed" });
  });

  it("does nothing while the flag is off", async () => {
    h.flag.mockResolvedValue(false);
    expect(await runGoogleMeetingSync(ctx)).toEqual({ items: 0, note: "flag off" });
    expect(h.discover).not.toHaveBeenCalled();
  });

  it("reads the least recently read meetings first and stops at the bound", async () => {
    h.list.mockResolvedValue([meetingRow("a", "ea", 60), meetingRow("b", "eb", null), meetingRow("c", "ec", 600), meetingRow("d", "ed", 120)]);
    await runGoogleMeetingSync(ctx);
    expect(h.prisma.scheduledMeeting.findUnique.mock.calls.map((c) => c[0].where.id)).toEqual(["b", "c"]);
  });

  it("skips meetings read in the last ten minutes unless Google reported a change", async () => {
    h.list.mockResolvedValue([meetingRow("a", "ea", 3), meetingRow("b", "eb", 5), meetingRow("c", "ec", 90)]);
    h.discover.mockResolvedValue({ dirtyKeys: new Set(["eb"]), splits: [], errors: [], commit: vi.fn() });
    await runGoogleMeetingSync({ ...ctx, settings: { maxMeetings: 10 } });
    expect(h.prisma.scheduledMeeting.findUnique.mock.calls.map((c) => c[0].where.id)).toEqual(["b", "c"]);
  });

  it("commits the discovery cursor only after every changed meeting was read", async () => {
    const commit = vi.fn();
    h.list.mockResolvedValue([meetingRow("a", "ea", 60), meetingRow("b", "eb", 60), meetingRow("c", "ec", 60)]);
    h.discover.mockResolvedValue({ dirtyKeys: new Set(["ea", "eb", "ec"]), splits: [], errors: [], commit });
    await runGoogleMeetingSync(ctx);
    expect(commit).not.toHaveBeenCalled();

    h.discover.mockResolvedValue({ dirtyKeys: new Set(["ea"]), splits: [], errors: [], commit });
    await runGoogleMeetingSync(ctx);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("hands a discovered split to the nearest live ancestor in its chain", async () => {
    const split = { id: "ea_R20261020T140000_R20261110T150000", source: { linkId: "link-a", calendarId: "primary" } };
    h.list.mockResolvedValue([meetingRow("a", "ea", 60)]);
    h.discover.mockResolvedValue({ dirtyKeys: new Set(), splits: [split], errors: [], commit: vi.fn() });
    await runGoogleMeetingSync(ctx);
    expect(h.read.mock.calls[0]![1].splits).toEqual([split]);
  });

  it("hands a discovered continuation to the row of the event it continues, so a lost DALI write is adopted", async () => {
    const marked = {
      id: "evt-new",
      continuation: { parentEventId: "ea", cut: new Date("2026-10-20T14:00:00Z") },
      source: { linkId: "link-a", calendarId: "primary" },
    };
    h.list.mockResolvedValue([meetingRow("a", "ea", 3), meetingRow("b", "eb", 3)]);
    h.discover.mockResolvedValue({ dirtyKeys: new Set(), splits: [marked], errors: [], commit: vi.fn() });
    await runGoogleMeetingSync({ ...ctx, settings: { maxMeetings: 10 } });
    expect(h.read.mock.calls).toHaveLength(1);
    expect(h.read.mock.calls[0]![1].splits).toEqual([marked]);
  });

  it.each([
    ["another member's calendar link", { linkId: "link-b", calendarId: "primary" }],
    ["another calendar on the meeting's link", { linkId: "link-a", calendarId: "side@group.calendar.google.com" }],
  ])("drops a continuation read from %s, and says so", async (_label, source) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const planted = { id: "evt-planted", continuation: { parentEventId: "ea", cut: new Date("2026-10-20T14:00:00Z") }, source };
    h.list.mockResolvedValue([meetingRow("a", "ea", 3), meetingRow("b", "eb", 3)]);
    h.discover.mockResolvedValue({ dirtyKeys: new Set(), splits: [planted], errors: [], commit: vi.fn() });
    const out = await runGoogleMeetingSync({ ...ctx, settings: { maxMeetings: 10 } });
    expect(h.read).not.toHaveBeenCalled();
    expect(h.apply).not.toHaveBeenCalled();
    expect(out.note).toContain("1 split(s) ignored from another calendar");
    expect(warn.mock.calls[0]![0]).toContain("evt-planted");
  });

  it("warns when the plan refuses a split", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h.apply.mockResolvedValue(applied({ skipped: ["split_wrong_organizer"] }));
    await reconcileMeeting("m1", { now: NOW });
    expect(warn).toHaveBeenCalledWith("[google-reconcile] m1 split not adopted: split_wrong_organizer");
  });

  it("keeps going when one meeting throws, and shares the revoked set across meetings", async () => {
    h.list.mockResolvedValue([meetingRow("a", "ea", null), meetingRow("b", "eb", 60)]);
    h.read.mockRejectedValueOnce(new Error("kaput")).mockResolvedValueOnce({ ...okRead, revokedLinks: ["l1"] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await runGoogleMeetingSync(ctx);
    expect(h.read).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({ items: 1, failed: 1, errors: ["meeting a: kaput"] });
    expect(res.note).toContain("1 read");
    expect(h.read.mock.calls[0]![1].revoked).toBe(h.read.mock.calls[1]![1].revoked);
  });

  it("keeps cancelled-in-Google rows in the poll for thirty days so a false cancel heals", async () => {
    h.prisma.googleReconcileLog.findMany.mockResolvedValue([{ scheduledMeetingId: "gone" }]);
    h.prisma.scheduledMeeting.findMany.mockResolvedValue([meetingRow("gone", "eg", 400)]);
    await runGoogleMeetingSync(ctx);
    expect(h.prisma.scheduledMeeting.findMany.mock.calls[0]![0].where).toMatchObject({ status: "Cancelled", cancelReason: "DeletedInGoogle" });
    expect(h.prisma.scheduledMeeting.findUnique.mock.calls.map((c) => c[0].where.id)).toEqual(["gone"]);
  });

  it("retries a pending push and records what it pushed", async () => {
    const pending = {
      id: "p1",
      title: "From DALI",
      selectedAt: new Date("2026-10-20T14:00:00Z"),
      durationMinutes: 60,
      recurrenceRule: null,
      externalEventId: "evp",
      organizerCalendarId: null,
      organizerCalendarLinkId: "l1",
      googleEventOrigin: "Created",
    };
    h.prisma.scheduledMeeting.findMany.mockResolvedValue([pending]);
    h.list.mockResolvedValue([]);

    const res = await runGoogleMeetingSync(ctx);

    expect(h.patch).toHaveBeenCalledWith(expect.objectContaining({ eventId: "evp", summary: "From DALI", startIso: "2026-10-20T14:00:00.000Z" }));
    expect(h.prisma.scheduledMeeting.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { googleSnapshot: { startIso: "2026-10-20T14:00:00.000Z", durationMinutes: 60, rule: null, title: "From DALI" }, googlePushPending: false },
    });
    expect(res.items).toBe(1);
  });

  it("leaves a push pending when Google refuses it", async () => {
    h.prisma.scheduledMeeting.findMany.mockResolvedValue([
      { id: "p1", title: "T", selectedAt: NOW, durationMinutes: 30, recurrenceRule: null, externalEventId: "evp", organizerCalendarId: null, organizerCalendarLinkId: "l1", googleEventOrigin: "Created" },
    ]);
    h.patch.mockRejectedValue(new Error("403"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await runGoogleMeetingSync(ctx);
    expect(h.prisma.scheduledMeeting.update).not.toHaveBeenCalled();
    expect(res).toMatchObject({ items: 0, failed: 1, errors: ["push p1: 403"] });
  });

  it("never pushes to a tracked meeting", async () => {
    h.prisma.scheduledMeeting.findMany.mockResolvedValue([
      { id: "p1", title: "T", selectedAt: NOW, durationMinutes: 30, recurrenceRule: null, externalEventId: "evp", organizerCalendarId: null, organizerCalendarLinkId: "l1", googleEventOrigin: "Tracked" },
    ]);
    await runGoogleMeetingSync(ctx);
    expect(h.patch).not.toHaveBeenCalled();
  });
});
