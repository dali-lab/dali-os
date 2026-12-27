import { beforeEach, describe, expect, it, vi } from "vitest";

const p = vi.hoisted(() => {
  const db = {
    booking: {
      create: vi.fn(),
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    bookingLink: { findUnique: vi.fn(), update: vi.fn() },
    scheduledMeeting: { findUnique: vi.fn() },
    userCalendarLink: { findFirst: vi.fn() },
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  return db;
});
vi.mock("~/lib/db.server", () => ({ prisma: p, Prisma: {} }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/calendar/lib/google-calendar.server", () => ({ fetchBusyEvents: vi.fn() }));
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://s3.example.com/${key}?signed`),
}));
vi.mock("~/calendar/lib/scheduled-meeting.server", () => ({
  createScheduledMeeting: vi.fn(),
  updateScheduledMeeting: vi.fn(),
  cancelScheduledMeeting: vi.fn(),
}));
vi.mock("~/booking/lib/booking-email.server", () => ({
  sendGuestEmail: vi.fn(),
  sendBookingCode: vi.fn(),
  notifyHost: vi.fn(),
}));
vi.mock("~/booking/lib/slots.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/booking/lib/slots.server")>()),
  loadSlots: vi.fn(),
}));

import {
  cancelScheduledMeeting,
  createScheduledMeeting,
  updateScheduledMeeting,
} from "~/calendar/lib/scheduled-meeting.server";
import { notifyHost, sendBookingCode, sendGuestEmail } from "~/booking/lib/booking-email.server";
import { loadSlots } from "~/booking/lib/slots.server";
import { emit } from "~/lib/events/emit.server";
import { codeMatches, hashCode, hashManageToken } from "~/booking/lib/booking-crypto.server";
import {
  cancelBookingByGuest,
  cancelBookingByHost,
  deleteLink,
  findSlotConflict,
  getManageView,
  holdSlot,
  listHostBookings,
  rescheduleBooking,
  resendCode,
  syncBookingsToMeeting,
  verifyAndConfirm,
  type Viewer,
} from "~/booking/lib/booking.server";
import type { LinkWithOwner } from "~/booking/lib/links.server";

const NOW = new Date("2026-12-01T12:00:00Z");
const START = new Date("2026-12-07T15:00:00Z");
const OTHER_START = new Date("2026-12-08T15:00:00Z");

const owner = {
  id: "host1",
  handle: "ada",
  firstName: "Ada",
  lastName: "Lovelace",
  photoUrl: null,
  timeZone: "America/New_York",
  email: "ada@example.edu",
  daliEmail: "ada@dali.example.edu",
  dartmouthEmail: null,
};

function link(over: Record<string, unknown> = {}): LinkWithOwner {
  return {
    id: "l1",
    ownerId: "host1",
    slug: "general",
    previousSlugs: [],
    title: "General meeting",
    description: "Say hi.",
    kind: "OneOnOne",
    durations: [30, 60],
    seats: 1,
    locationKind: "Meet",
    locationText: null,
    roomId: null,
    useWorkingHours: true,
    windows: [],
    minNoticeMin: 0,
    maxDaysAhead: 60,
    bufferMin: 15,
    dailyCap: null,
    audience: "AnyoneWithLink",
    listed: false,
    artSalt: null,
    pausedAt: null,
    deletedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    owner,
    ...over,
  } as LinkWithOwner;
}

function bookingRow(over: Record<string, unknown> = {}, linkOver: Record<string, unknown> = {}) {
  return {
    id: "b1",
    linkId: "l1",
    scheduledMeetingId: null,
    startTime: START,
    durationMinutes: 30,
    guestName: "Grace Hopper",
    guestEmail: "grace@example.edu",
    guestUserId: null,
    note: "About the kiosk",
    timezone: "America/Los_Angeles",
    ip: "1.2.3.4",
    status: "Held",
    heldUntil: new Date(NOW.getTime() + 600_000),
    codeHash: hashCode("b1", "123456"),
    codeExpiresAt: new Date(NOW.getTime() + 600_000),
    codeAttempts: 0,
    codeSends: 1,
    verifiedAt: null,
    manageTokenHash: null,
    cancelledBy: null,
    cancelNote: null,
    cancelledAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    link: link(linkOver),
    scheduledMeeting: null,
    ...over,
  };
}

const open = (start: Date, over: Record<string, unknown> = {}) => ({
  durationMin: 30,
  hostTimezone: "America/New_York",
  slots: [{ start: start.toISOString(), end: new Date(start.getTime() + 1_800_000).toISOString(), seatsLeft: 1, full: false, ...over }],
});

const request = {
  start: START.toISOString(),
  durationMin: 30,
  name: "Grace Hopper",
  email: "grace@example.edu",
  note: "About the kiosk",
  timezone: "America/Los_Angeles",
};
const member: Viewer = { userId: "g1", name: "Grace Hopper", email: "grace@dali.example.edu", isMember: true };

beforeEach(() => {
  vi.clearAllMocks();
  p.$transaction.mockImplementation(async (fn: (tx: typeof p) => unknown) => fn(p));
  p.booking.count.mockResolvedValue(0);
  p.booking.findMany.mockResolvedValue([]);
  p.booking.create.mockResolvedValue({});
  p.booking.update.mockResolvedValue({});
  p.booking.updateMany.mockResolvedValue({ count: 1 });
  p.booking.findFirst.mockResolvedValue(null);
  p.userCalendarLink.findFirst.mockResolvedValue({ id: "cal1", externalEmail: "ada@gmail.example.com" });
  vi.mocked(loadSlots).mockResolvedValue(open(START));
  vi.mocked(createScheduledMeeting).mockResolvedValue({
    ok: true,
    meeting: { id: "m1", meetingUrl: "https://meet.google.com/abc" },
    gcalError: null,
  } as never);
  vi.mocked(updateScheduledMeeting).mockResolvedValue({ ok: true } as never);
  vi.mocked(cancelScheduledMeeting).mockResolvedValue({ ok: true, alreadyCancelled: false } as never);
});

describe("holdSlot rejections", () => {
  const hold = (l: LinkWithOwner, viewer: Viewer | null = null, req = request) =>
    holdSlot({ link: l, request: req, viewer, ip: "1.2.3.4", now: NOW });

  it("rejects paused and deleted links before doing any work", async () => {
    expect(await hold(link({ pausedAt: NOW }))).toEqual({ ok: false, error: "paused" });
    expect(await hold(link({ deletedAt: NOW }))).toEqual({ ok: false, error: "not_found" });
    expect(loadSlots).not.toHaveBeenCalled();
    expect(p.booking.create).not.toHaveBeenCalled();
  });

  it("keeps members-only links closed to anonymous guests and to signed-in non-members", async () => {
    const l = link({ audience: "MembersOnly" });
    expect(await hold(l)).toEqual({ ok: false, error: "members_only" });
    expect(await hold(l, { ...member, isMember: false })).toEqual({ ok: false, error: "members_only" });
    expect(p.booking.create).not.toHaveBeenCalled();
  });

  it("validates length, time, timezone, name and email", async () => {
    expect(await hold(link(), null, { ...request, durationMin: 45 })).toEqual({ ok: false, error: "invalid" });
    expect(await hold(link(), null, { ...request, timezone: "Mars/Base" })).toEqual({ ok: false, error: "invalid" });
    expect(await hold(link(), null, { ...request, start: "2026-11-30T15:00:00.000Z" })).toEqual({
      ok: false,
      error: "in_the_past",
    });
    expect(await hold(link(), null, { ...request, email: "nope" })).toEqual({ ok: false, error: "invalid" });
    expect(await hold(link(), null, { ...request, name: "  " })).toEqual({ ok: false, error: "invalid" });
    expect(p.booking.create).not.toHaveBeenCalled();
  });

  it("rejects a time that is not an open slot, or a full one", async () => {
    vi.mocked(loadSlots).mockResolvedValue(open(OTHER_START));
    expect(await hold(link())).toEqual({ ok: false, error: "slot_unavailable" });
    vi.mocked(loadSlots).mockResolvedValue(open(START, { full: true, seatsLeft: 0 }));
    expect(await hold(link())).toEqual({ ok: false, error: "slot_unavailable" });
    expect(p.booking.create).not.toHaveBeenCalled();
  });

  it("caps hold attempts per IP per hour in Postgres", async () => {
    p.booking.count.mockResolvedValueOnce(10);
    expect(await hold(link())).toEqual({ ok: false, error: "rate_limited" });
    expect(p.booking.count).toHaveBeenCalledWith({
      where: { ip: "1.2.3.4", createdAt: { gte: new Date(NOW.getTime() - 3_600_000) } },
    });
    expect(p.booking.create).not.toHaveBeenCalled();
  });

  it("lets nine attempts through but not the tenth", async () => {
    p.booking.count.mockResolvedValueOnce(9).mockResolvedValueOnce(0);
    expect((await hold(link())).ok).toBe(true);
  });

  it("caps upcoming bookings per email per link", async () => {
    p.booking.count.mockResolvedValueOnce(0).mockResolvedValueOnce(3);
    expect(await hold(link())).toEqual({ ok: false, error: "too_many_upcoming" });
    expect(p.booking.count).toHaveBeenLastCalledWith({
      where: expect.objectContaining({ linkId: "l1", guestEmail: "grace@example.edu", startTime: { gt: NOW } }),
    });
    expect(p.booking.create).not.toHaveBeenCalled();
  });

  it("skips the IP cap when there is no IP", async () => {
    await holdSlot({ link: link(), request, viewer: null, ip: null, now: NOW });
    expect(p.booking.count).toHaveBeenCalledTimes(1);
  });

  it("refuses a slot another booking took inside the transaction", async () => {
    p.booking.findMany.mockResolvedValue([
      { linkId: "other", startTime: START, durationMinutes: 30, status: "Confirmed", heldUntil: null },
    ]);
    expect(await hold(link())).toEqual({ ok: false, error: "slot_taken" });
    expect(p.booking.create).not.toHaveBeenCalled();
  });
});

describe("holdSlot success", () => {
  it("holds for ten minutes under a host lock and emails a hashed code to an anonymous guest", async () => {
    const result = await holdSlot({ link: link(), request, viewer: null, ip: "1.2.3.4", now: NOW });
    expect(result).toMatchObject({ ok: true, needsCode: true, heldUntil: "2026-12-01T12:10:00.000Z" });
    expect(p.$executeRaw).toHaveBeenCalledTimes(1);
    const data = p.booking.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      linkId: "l1",
      status: "Held",
      guestEmail: "grace@example.edu",
      guestUserId: null,
      note: "About the kiosk",
      ip: "1.2.3.4",
      timezone: "America/Los_Angeles",
      heldUntil: new Date("2026-12-01T12:10:00Z"),
      codeSends: 1,
    });
    const sent = vi.mocked(sendBookingCode).mock.calls[0][0];
    expect(sent).toMatchObject({ email: "grace@example.edu", hostName: "Ada Lovelace" });
    expect(sent.code).toMatch(/^\d{6}$/);
    expect(data.codeHash).not.toContain(sent.code);
    expect(codeMatches(data.id, sent.code, data.codeHash)).toBe(true);
    expect(createScheduledMeeting).not.toHaveBeenCalled();
  });

  it("confirms a signed-in member straight away with no code", async () => {
    const held = bookingRow({ guestUserId: "g1", verifiedAt: NOW, codeHash: null });
    const confirmed = bookingRow({ status: "Confirmed", scheduledMeetingId: "m1", scheduledMeeting: { meetingUrl: "https://meet.google.com/abc", title: "t", guestEmails: [], participantUserIds: [] } });
    p.booking.findUnique.mockResolvedValueOnce(held).mockResolvedValueOnce(confirmed);
    const result = await holdSlot({ link: link(), request, viewer: member, ip: "1.2.3.4", now: NOW });
    expect(result).toMatchObject({ ok: true, needsCode: false, booking: { status: "Confirmed" } });
    expect(result).toHaveProperty("manageToken", expect.any(String));
    const data = p.booking.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ guestUserId: "g1", guestEmail: "grace@dali.example.edu", verifiedAt: NOW });
    expect("codeHash" in data).toBe(false);
    expect(sendBookingCode).not.toHaveBeenCalled();
    expect(createScheduledMeeting).toHaveBeenCalledTimes(1);
  });

  it("trims and caps the note", async () => {
    await holdSlot({ link: link(), request: { ...request, note: `  ${"x".repeat(1500)}  ` }, viewer: null, ip: null, now: NOW });
    expect(p.booking.create.mock.calls[0][0].data.note).toHaveLength(1000);
  });
});

describe("findSlotConflict", () => {
  const base = { id: "l1", ownerId: "host1", kind: "OneOnOne", seats: 1, bufferMin: 15, dailyCap: null } as const;
  const check = (l: Parameters<typeof findSlotConflict>[1], rows: unknown[], ex?: string) => {
    p.booking.findMany.mockResolvedValue(rows);
    return findSlotConflict(p as never, l, START, 30, "America/New_York", NOW, ex);
  };
  const b = (startMin: number, over: Record<string, unknown> = {}) => ({
    linkId: "l1",
    startTime: new Date(START.getTime() + startMin * 60_000),
    durationMinutes: 30,
    status: "Confirmed",
    heldUntil: null,
    ...over,
  });

  it("blocks overlaps and buffer-adjacent bookings, but not distant ones", async () => {
    expect(await check(base, [b(0)])).toBe("slot_taken");
    expect(await check(base, [b(-40)])).toBe("slot_taken");
    expect(await check(base, [b(35)])).toBe("slot_taken");
    expect(await check(base, [b(-60)])).toBeNull();
    expect(await check(base, [b(60)])).toBeNull();
  });

  it("ignores expired holds, and excludes the booking being confirmed", async () => {
    expect(await check(base, [b(0, { status: "Held", heldUntil: new Date(NOW.getTime() - 1) })])).toBeNull();
    await check(base, [], "b9");
    expect(p.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { not: "b9" } }) }),
    );
  });

  it("looks across every link the host owns", async () => {
    await check(base, []);
    expect(p.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ link: { ownerId: "host1" } }) }),
    );
  });

  it("shares an office hours slot until the seats run out", async () => {
    const oh = { ...base, kind: "OfficeHours", seats: 2 } as const;
    expect(await check(oh, [b(0)])).toBeNull();
    expect(await check(oh, [b(0), b(0)])).toBe("slot_taken");
    expect(await check(oh, [b(0), b(0, { linkId: "other" })])).toBe("slot_taken");
    expect(await check(oh, [b(15)])).toBe("slot_taken");
  });

  it("enforces the daily cap in the host's day", async () => {
    const capped = { ...base, dailyCap: 2 } as const;
    expect(await check(capped, [b(-120), b(-180)])).toBe("daily_cap");
    expect(await check(capped, [b(-120)])).toBeNull();
    expect(await check(capped, [b(-120, { linkId: "other" }), b(-180, { linkId: "other" })])).toBeNull();
    expect(await check(capped, [b(24 * 60), b(24 * 60 + 60)])).toBeNull();
  });
});

describe("verifyAndConfirm", () => {
  const confirmedAfter = (over: Record<string, unknown> = {}) =>
    bookingRow({
      status: "Confirmed",
      scheduledMeetingId: "m1",
      scheduledMeeting: { meetingUrl: "https://meet.google.com/abc", title: "t", guestEmails: ["grace@example.edu"], participantUserIds: [] },
      ...over,
    });

  it("reports unknown, expired and exhausted holds without comparing the code", async () => {
    p.booking.findUnique.mockResolvedValueOnce(null);
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toEqual({ ok: false, error: "not_found" });
    p.booking.findUnique.mockResolvedValueOnce(bookingRow({ heldUntil: new Date(NOW.getTime() - 1) }));
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toEqual({ ok: false, error: "hold_expired" });
    p.booking.findUnique.mockResolvedValueOnce(bookingRow({ codeAttempts: 5 }));
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toMatchObject({
      ok: false,
      error: "too_many_attempts",
    });
    p.booking.findUnique.mockResolvedValueOnce(bookingRow({ codeExpiresAt: new Date(NOW.getTime() - 1) }));
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toEqual({ ok: false, error: "code_expired" });
    expect(p.booking.updateMany).not.toHaveBeenCalled();
  });

  it("counts a wrong attempt and says how many are left", async () => {
    p.booking.findUnique.mockResolvedValueOnce(bookingRow({ codeAttempts: 1 }));
    const result = await verifyAndConfirm({ bookingId: "b1", code: "000000", now: NOW });
    expect(result).toEqual({ ok: false, error: "bad_code", attemptsLeft: 3 });
    expect(p.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", status: "Held", codeAttempts: 1 },
      data: { codeAttempts: { increment: 1 } },
    });
    expect(createScheduledMeeting).not.toHaveBeenCalled();
  });

  it("locks out on the fifth wrong attempt", async () => {
    p.booking.findUnique.mockResolvedValueOnce(bookingRow({ codeAttempts: 4 }));
    expect(await verifyAndConfirm({ bookingId: "b1", code: "000000", now: NOW })).toEqual({
      ok: false,
      error: "too_many_attempts",
      attemptsLeft: 0,
    });
  });

  it("refuses when a parallel guess already used the attempt", async () => {
    p.booking.findUnique.mockResolvedValueOnce(bookingRow());
    p.booking.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toMatchObject({ ok: false, error: "too_many_attempts" });
  });

  it("confirms with the right code, creating the meeting and sending the manage link only in email", async () => {
    p.booking.findUnique.mockResolvedValueOnce(bookingRow()).mockResolvedValueOnce(bookingRow()).mockResolvedValueOnce(confirmedAfter());
    const result = await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    expect(result.ok).toBe(true);
    const token = (result as { manageToken: string }).manageToken;

    const claim = p.booking.updateMany.mock.calls.find((c) => c[0].data.status === "Confirmed")![0];
    expect(claim.where).toMatchObject({ id: "b1", status: "Held" });
    expect(claim.data.manageTokenHash).toBe(hashManageToken(token));
    expect(claim.data.codeHash).toBeNull();
    expect(JSON.stringify([p.booking.update.mock.calls, p.booking.updateMany.mock.calls])).not.toContain(token);

    expect(createScheduledMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        organizerId: "host1",
        organizerCalendarLinkId: "cal1",
        title: "General meeting with Grace Hopper",
        durationMinutes: 30,
        startTime: START.toISOString(),
        addMeet: true,
        guestEmails: ["grace@example.edu"],
        scope: { type: "None" },
      }),
    );
    expect(p.booking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { scheduledMeetingId: "m1" } });
    expect(sendGuestEmail).toHaveBeenCalledWith(expect.objectContaining({ kind: "guest.confirmed", manageToken: token }));
    expect(notifyHost).toHaveBeenCalledWith(expect.objectContaining({ kind: "created", hostUserId: "host1", note: "About the kiosk" }));
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "booking.confirmed",
      entityId: "b1",
      actor: { kind: "system" },
      data: { linkId: "l1" },
    });
    expect(JSON.stringify(vi.mocked(emit).mock.calls)).not.toContain("grace@example.edu");
  });

  it("emits no confirmation when the claim loses to an expired hold", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow());
    p.booking.updateMany.mockResolvedValue({ count: 0 });
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toMatchObject({ ok: false });
    expect(emit).not.toHaveBeenCalledWith(p, expect.objectContaining({ type: "booking.confirmed" }));
  });

  it("mails a Meet booking as Google Meet with the link for the join button", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow());
    await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    expect(vi.mocked(sendGuestEmail).mock.calls[0][0].ctx).toMatchObject({
      where: "Google Meet",
      joinUrl: "https://meet.google.com/abc",
    });
  });

  it("does not add Meet for an in person link and passes the place along", async () => {
    const l = { locationKind: "InPerson", locationText: "Pod Appa" };
    p.booking.findUnique.mockResolvedValue(bookingRow({}, l));
    await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    expect(createScheduledMeeting).toHaveBeenCalledWith(expect.objectContaining({ addMeet: false, location: "Pod Appa" }));
    expect(vi.mocked(sendGuestEmail).mock.calls[0][0].ctx).toMatchObject({ where: "Pod Appa", joinUrl: null });
  });

  it("releases the hold when the slot went away before confirming", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow());
    vi.mocked(loadSlots).mockResolvedValue(open(OTHER_START));
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toEqual({ ok: false, error: "slot_unavailable" });
    expect(p.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "b1", status: "Held" }, data: expect.objectContaining({ status: "Cancelled" }) }),
    );
    expect(createScheduledMeeting).not.toHaveBeenCalled();
  });

  it("re-checks for a double book inside the write", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow());
    p.booking.findMany.mockResolvedValue([
      { linkId: "other", startTime: START, durationMinutes: 30, status: "Confirmed", heldUntil: null },
    ]);
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toEqual({ ok: false, error: "slot_unavailable" });
    expect(p.booking.updateMany.mock.calls.some((c) => c[0].data.status === "Confirmed")).toBe(false);
    expect(createScheduledMeeting).not.toHaveBeenCalled();
  });

  it("gives the slot back when the calendar event cannot be made", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow());
    vi.mocked(createScheduledMeeting).mockResolvedValue({ ok: false, error: "Invalid calendar link" });
    expect(await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).toEqual({ ok: false, error: "slot_unavailable" });
    expect(p.booking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: expect.objectContaining({ status: "Cancelled", manageTokenHash: null }),
    });
    expect(emit).toHaveBeenLastCalledWith(p, {
      type: "booking.cancelled",
      entityId: "b1",
      actor: { kind: "system" },
      data: { linkId: "l1", by: "System" },
    });
    expect(sendGuestEmail).not.toHaveBeenCalled();
  });

  it("still confirms when the confirmation email fails", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow());
    vi.mocked(sendGuestEmail).mockRejectedValueOnce(new Error("smtp"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW })).ok).toBe(true);
  });
});

describe("office hours meetings", () => {
  const oh = { kind: "OfficeHours", seats: 3, durations: [30] };

  it("makes one meeting for the first guest, hides guests from each other and keeps notes out of the invite", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow({}, oh));
    await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    const input = vi.mocked(createScheduledMeeting).mock.calls[0][0];
    expect(input.guestsCanSeeOtherGuests).toBe(false);
    expect(input.title).toBe("General meeting");
    expect(input.description).toBe("Say hi.");
    expect(JSON.stringify(input)).not.toContain("About the kiosk");
  });

  it("adds the next guest to the slot's existing meeting instead of making another", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow({}, oh));
    p.booking.findFirst.mockResolvedValue({ scheduledMeetingId: "m-shared" });
    p.scheduledMeeting.findUnique.mockResolvedValue({
      title: "General meeting",
      durationMinutes: 30,
      selectedAt: START,
      guestEmails: ["first@example.edu"],
      participantUserIds: [],
      status: "Confirmed",
      meetingUrl: "https://meet.google.com/shared",
    });
    await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    expect(createScheduledMeeting).not.toHaveBeenCalled();
    expect(updateScheduledMeeting).toHaveBeenCalledWith(
      "m-shared",
      "host1",
      expect.objectContaining({ guestEmails: ["first@example.edu", "grace@example.edu"], startTime: START.toISOString() }),
    );
    expect(p.booking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { scheduledMeetingId: "m-shared" } });
  });
});

describe("resendCode", () => {
  it("sends a new code, caps sends, and refuses once verified or expired", async () => {
    p.booking.findUnique.mockResolvedValueOnce(bookingRow());
    expect(await resendCode({ bookingId: "b1", now: NOW })).toEqual({ ok: true });
    expect(vi.mocked(sendBookingCode).mock.calls[0][0].code).toMatch(/^\d{6}$/);
    expect(p.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ codeAttempts: 0, codeSends: { increment: 1 } }) }),
    );

    p.booking.findUnique.mockResolvedValueOnce(bookingRow({ codeSends: 3 }));
    expect(await resendCode({ bookingId: "b1", now: NOW })).toEqual({ ok: false, error: "rate_limited" });
    p.booking.findUnique.mockResolvedValueOnce(bookingRow({ verifiedAt: NOW }));
    expect(await resendCode({ bookingId: "b1", now: NOW })).toEqual({ ok: false, error: "not_found" });
    p.booking.findUnique.mockResolvedValueOnce(bookingRow({ heldUntil: new Date(NOW.getTime() - 1) }));
    expect(await resendCode({ bookingId: "b1", now: NOW })).toEqual({ ok: false, error: "hold_expired" });
    expect(sendBookingCode).toHaveBeenCalledTimes(1);
  });
});

describe("manage by token", () => {
  const confirmed = (over: Record<string, unknown> = {}, linkOver: Record<string, unknown> = {}) =>
    bookingRow(
      {
        status: "Confirmed",
        heldUntil: null,
        codeHash: null,
        scheduledMeetingId: "m1",
        scheduledMeeting: { meetingUrl: "https://meet.google.com/abc", title: "General meeting with Grace Hopper", guestEmails: ["grace@example.edu"], participantUserIds: [] },
        ...over,
      },
      linkOver,
    );

  it("looks the booking up by the token's hash and never shows a held booking", async () => {
    p.booking.findUnique.mockResolvedValueOnce(confirmed());
    const view = await getManageView("raw-token", NOW);
    expect(p.booking.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { manageTokenHash: hashManageToken("raw-token") } }),
    );
    expect(view).toMatchObject({ bookingId: "b1", status: "Confirmed", canReschedule: true, meetingUrl: "https://meet.google.com/abc" });
    expect(JSON.stringify(view)).not.toContain("About the kiosk");
    p.booking.findUnique.mockResolvedValueOnce(bookingRow());
    expect(await getManageView("raw-token", NOW)).toBeNull();
    p.booking.findUnique.mockResolvedValueOnce(null);
    expect(await getManageView("nope", NOW)).toBeNull();
  });

  it("shows the guest a signed host photo URL, not the stored key", async () => {
    p.booking.findUnique.mockResolvedValueOnce(
      confirmed({}, { owner: { ...owner, photoUrl: "uploads/avatars/u1/a.webp" } }),
    );
    expect((await getManageView("t", NOW))?.link.host.photoUrl).toBe(
      "https://s3.example.com/uploads/avatars/u1/a.webp?signed",
    );
  });

  it("stops reschedule on a paused link but keeps the view", async () => {
    p.booking.findUnique.mockResolvedValueOnce(confirmed({}, { pausedAt: NOW }));
    expect((await getManageView("t", NOW))?.canReschedule).toBe(false);
  });

  describe("reschedule", () => {
    const move = (start = OTHER_START) => rescheduleBooking({ token: "t", start: start.toISOString(), now: NOW });

    it("moves the booking and the meeting, then tells both sides", async () => {
      p.booking.findUnique.mockResolvedValueOnce(confirmed()).mockResolvedValueOnce(confirmed({ startTime: OTHER_START }));
      vi.mocked(loadSlots).mockResolvedValue(open(OTHER_START));
      const result = await move();
      expect(result.ok).toBe(true);
      expect(p.booking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { startTime: OTHER_START } });
      expect(updateScheduledMeeting).toHaveBeenCalledWith(
        "m1",
        "host1",
        expect.objectContaining({ startTime: OTHER_START.toISOString(), guestEmails: ["grace@example.edu"] }),
      );
      const revision = String(Math.floor(OTHER_START.getTime() / 60_000));
      expect(sendGuestEmail).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "guest.rescheduled", manageToken: "t", previousStart: START, revision }),
      );
      expect(notifyHost).toHaveBeenCalledWith(expect.objectContaining({ kind: "rescheduled", previousStart: START, revision }));
      expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
        type: "booking.rescheduled",
        entityId: "b1",
        actor: { kind: "system" },
        data: { linkId: "l1", previousStart: START.toISOString(), start: OTHER_START.toISOString() },
      });
    });

    it("asks for open slots without counting its own booking", async () => {
      p.booking.findUnique.mockResolvedValueOnce(confirmed());
      vi.mocked(loadSlots).mockResolvedValue(open(OTHER_START));
      await move();
      expect(loadSlots).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ excludeBookingId: "b1" }));
    });

    it("refuses an unknown token, a taken slot, the same time, the past, and a cancelled booking", async () => {
      p.booking.findUnique.mockResolvedValueOnce(null);
      expect(await move()).toEqual({ ok: false, error: "not_found" });

      p.booking.findUnique.mockResolvedValueOnce(confirmed());
      vi.mocked(loadSlots).mockResolvedValue(open(START));
      expect(await move()).toEqual({ ok: false, error: "slot_unavailable" });

      p.booking.findUnique.mockResolvedValueOnce(confirmed());
      expect(await move(START)).toEqual({ ok: false, error: "invalid" });

      p.booking.findUnique.mockResolvedValueOnce(confirmed());
      expect(await move(new Date("2026-11-30T15:00:00Z"))).toEqual({ ok: false, error: "in_the_past" });

      p.booking.findUnique.mockResolvedValueOnce(confirmed({ status: "Cancelled" }));
      expect(await move()).toEqual({ ok: false, error: "already_cancelled" });

      p.booking.findUnique.mockResolvedValueOnce(confirmed({}, { pausedAt: NOW }));
      expect(await move()).toEqual({ ok: false, error: "paused" });

      expect(p.booking.update).not.toHaveBeenCalled();
      expect(updateScheduledMeeting).not.toHaveBeenCalled();
    });

    it("refuses when a double book appears inside the write", async () => {
      p.booking.findUnique.mockResolvedValueOnce(confirmed());
      vi.mocked(loadSlots).mockResolvedValue(open(OTHER_START));
      p.booking.findMany.mockResolvedValue([
        { linkId: "other", startTime: OTHER_START, durationMinutes: 30, status: "Confirmed", heldUntil: null },
      ]);
      expect(await move()).toEqual({ ok: false, error: "slot_unavailable" });
      expect(p.booking.update).not.toHaveBeenCalled();
    });

    it("moves an office hours guest to the new slot's meeting without moving everyone else", async () => {
      const oh = { kind: "OfficeHours", seats: 3 };
      p.booking.findUnique.mockResolvedValueOnce(confirmed({}, oh)).mockResolvedValueOnce(confirmed({ startTime: OTHER_START }, oh));
      vi.mocked(loadSlots).mockResolvedValue(open(OTHER_START));
      p.booking.count.mockResolvedValue(2);
      p.scheduledMeeting.findUnique.mockResolvedValue({
        title: "General meeting",
        durationMinutes: 30,
        selectedAt: START,
        guestEmails: ["grace@example.edu", "other@example.edu"],
        participantUserIds: [],
      });
      await move();
      expect(updateScheduledMeeting).toHaveBeenCalledWith(
        "m1",
        "host1",
        expect.objectContaining({ startTime: START.toISOString(), guestEmails: ["other@example.edu"] }),
      );
      expect(cancelScheduledMeeting).not.toHaveBeenCalled();
      expect(createScheduledMeeting).toHaveBeenCalledWith(expect.objectContaining({ startTime: OTHER_START.toISOString() }));
    });
  });

  describe("cancel by guest", () => {
    it("cancels the booking and meeting, confirms to the guest and tells the host with the note", async () => {
      p.booking.findUnique.mockResolvedValueOnce(confirmed()).mockResolvedValueOnce(confirmed({ status: "Cancelled", cancelledBy: "Guest" }));
      const result = await cancelBookingByGuest({ token: "t", note: " Cannot make it ", now: NOW });
      expect(result.ok).toBe(true);
      expect(p.booking.updateMany).toHaveBeenCalledWith({
        where: { id: "b1", status: { in: ["Held", "Confirmed"] } },
        data: expect.objectContaining({ status: "Cancelled", cancelledBy: "Guest", cancelNote: "Cannot make it" }),
      });
      expect(cancelScheduledMeeting).toHaveBeenCalledWith("m1", "host1", { sendUpdates: "all" });
      expect(sendGuestEmail).toHaveBeenCalledWith(expect.objectContaining({ kind: "guest.cancelled" }));
      expect(notifyHost).toHaveBeenCalledWith(expect.objectContaining({ kind: "cancelled", note: "Cannot make it" }));
      expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
        type: "booking.cancelled",
        entityId: "b1",
        actor: { kind: "system" },
        data: { linkId: "l1", by: "Guest" },
      });
    });

    it("refuses unknown, already cancelled and past bookings", async () => {
      p.booking.findUnique.mockResolvedValueOnce(null);
      expect(await cancelBookingByGuest({ token: "t", now: NOW })).toEqual({ ok: false, error: "not_found" });
      p.booking.findUnique.mockResolvedValueOnce(confirmed({ status: "Cancelled" }));
      expect(await cancelBookingByGuest({ token: "t", now: NOW })).toEqual({ ok: false, error: "already_cancelled" });
      p.booking.findUnique.mockResolvedValueOnce(confirmed());
      expect(await cancelBookingByGuest({ token: "t", now: new Date("2026-12-08T00:00:00Z") })).toEqual({
        ok: false,
        error: "in_the_past",
      });
      expect(p.booking.updateMany).not.toHaveBeenCalled();
    });

    it("loses gracefully to a parallel cancel", async () => {
      p.booking.findUnique.mockResolvedValueOnce(confirmed());
      p.booking.updateMany.mockResolvedValueOnce({ count: 0 });
      expect(await cancelBookingByGuest({ token: "t", now: NOW })).toEqual({ ok: false, error: "already_cancelled" });
      expect(cancelScheduledMeeting).not.toHaveBeenCalled();
      expect(sendGuestEmail).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalled();
    });

    it("keeps an office hours meeting when other guests remain", async () => {
      const oh = { kind: "OfficeHours", seats: 3 };
      p.booking.findUnique.mockResolvedValueOnce(confirmed({}, oh)).mockResolvedValueOnce(confirmed({ status: "Cancelled" }, oh));
      p.booking.count.mockResolvedValue(1);
      p.scheduledMeeting.findUnique.mockResolvedValue({
        title: "General meeting",
        durationMinutes: 30,
        selectedAt: START,
        guestEmails: ["grace@example.edu", "other@example.edu"],
        participantUserIds: [],
      });
      await cancelBookingByGuest({ token: "t", now: NOW });
      expect(cancelScheduledMeeting).not.toHaveBeenCalled();
      expect(updateScheduledMeeting).toHaveBeenCalledWith(
        "m1",
        "host1",
        expect.objectContaining({ guestEmails: ["other@example.edu"] }),
      );
    });

    it("cancels the meeting when the last office hours guest leaves", async () => {
      const oh = { kind: "OfficeHours", seats: 3 };
      p.booking.findUnique.mockResolvedValueOnce(confirmed({}, oh)).mockResolvedValueOnce(confirmed({ status: "Cancelled" }, oh));
      p.booking.count.mockResolvedValue(0);
      await cancelBookingByGuest({ token: "t", now: NOW });
      expect(cancelScheduledMeeting).toHaveBeenCalledWith("m1", "host1", { sendUpdates: "all" });
    });

    it("cancelling an unconfirmed hold sends nothing", async () => {
      p.booking.findUnique.mockResolvedValueOnce(bookingRow({ manageTokenHash: "x" }));
      expect(await cancelBookingByGuest({ token: "t", now: NOW })).toEqual({ ok: false, error: "not_found" });
    });
  });
});

describe("cancel by host", () => {
  const confirmed = (over: Record<string, unknown> = {}) =>
    bookingRow({ status: "Confirmed", scheduledMeetingId: "m1", scheduledMeeting: null, ...over });

  it("is owner-only", async () => {
    p.booking.findUnique.mockResolvedValueOnce(confirmed());
    expect(await cancelBookingByHost({ hostId: "someone-else", bookingId: "b1" })).toEqual({ ok: false, error: "not_found" });
    p.booking.findUnique.mockResolvedValueOnce(null);
    expect(await cancelBookingByHost({ hostId: "host1", bookingId: "nope" })).toEqual({ ok: false, error: "not_found" });
    expect(p.booking.updateMany).not.toHaveBeenCalled();
  });

  it("cancels with the note, emails the guest and does not notify the host", async () => {
    p.booking.findUnique.mockResolvedValueOnce(confirmed()).mockResolvedValueOnce(confirmed({ status: "Cancelled" }));
    const result = await cancelBookingByHost({ hostId: "host1", bookingId: "b1", note: " Something came up " });
    expect(result.ok).toBe(true);
    expect(p.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ cancelledBy: "Host", cancelNote: "Something came up" }) }),
    );
    expect(cancelScheduledMeeting).toHaveBeenCalledWith("m1", "host1", { sendUpdates: "all" });
    expect(sendGuestEmail).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "guest.cancelled-by-host", hostNote: "Something came up" }),
    );
    expect(notifyHost).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "booking.cancelled",
      entityId: "b1",
      actor: { kind: "member", userId: "host1" },
      data: { linkId: "l1", by: "Host" },
    });
  });
});

describe("deleteLink", () => {
  const stored = (over: Record<string, unknown> = {}) => ({ id: "l1", ownerId: "host1", slug: "general", deletedAt: null, ...over });

  it("is owner-only", async () => {
    p.bookingLink.findUnique.mockResolvedValue(stored({ ownerId: "other" }));
    expect(await deleteLink({ ownerId: "host1", linkId: "l1", upcoming: "keep", now: NOW })).toEqual({ ok: false, error: "not_found" });
    p.bookingLink.findUnique.mockResolvedValue(stored({ deletedAt: NOW }));
    expect(await deleteLink({ ownerId: "host1", linkId: "l1", upcoming: "keep", now: NOW })).toEqual({ ok: false, error: "not_found" });
    expect(p.bookingLink.update).not.toHaveBeenCalled();
  });

  it("keeps upcoming bookings by default, soft deleting and freeing the slug", async () => {
    p.bookingLink.findUnique.mockResolvedValue(stored());
    expect(await deleteLink({ ownerId: "host1", linkId: "l1", upcoming: "keep", now: NOW })).toEqual({ ok: true, cancelled: 0 });
    expect(p.booking.findMany).not.toHaveBeenCalled();
    expect(p.bookingLink.update).toHaveBeenCalledWith({
      where: { id: "l1" },
      data: { deletedAt: NOW, slug: "general~l1", previousSlugs: [] },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "booking_link.deleted",
      entityId: "l1",
      actor: { kind: "member", userId: "host1" },
      data: { cancelledBookings: 0 },
    });
  });

  it("emits nothing when the link is not the host's", async () => {
    p.bookingLink.findUnique.mockResolvedValue(stored({ ownerId: "other" }));
    await deleteLink({ ownerId: "host1", linkId: "l1", upcoming: "keep", now: NOW });
    expect(emit).not.toHaveBeenCalled();
  });

  it("cancels each upcoming booking with the host's note when asked", async () => {
    p.bookingLink.findUnique.mockResolvedValue(stored());
    p.booking.findMany.mockResolvedValueOnce([{ id: "b1" }, { id: "b2" }]);
    p.booking.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      bookingRow({ id: where.id, status: "Confirmed", scheduledMeetingId: null }),
    );
    const result = await deleteLink({ ownerId: "host1", linkId: "l1", upcoming: "cancel", note: "Closing this link", now: NOW });
    expect(result).toEqual({ ok: true, cancelled: 2 });
    expect(emit).toHaveBeenCalledWith(p, expect.objectContaining({ type: "booking_link.deleted", data: { cancelledBookings: 2 } }));
    expect(vi.mocked(emit).mock.calls.filter(([, e]) => e.type === "booking.cancelled")).toHaveLength(2);
    expect(p.booking.findMany).toHaveBeenCalledWith({
      where: { linkId: "l1", status: "Confirmed", startTime: { gt: NOW } },
      select: { id: true },
    });
    expect(vi.mocked(sendGuestEmail).mock.calls.map((c) => [c[0].kind, c[0].hostNote])).toEqual([
      ["guest.cancelled-by-host", "Closing this link"],
      ["guest.cancelled-by-host", "Closing this link"],
    ]);
  });
});

describe("listHostBookings", () => {
  it("lists only the host's confirmed upcoming bookings unless asked for more", async () => {
    p.booking.findMany.mockResolvedValue([]);
    await listHostBookings("host1", { linkId: "l1", now: NOW });
    expect(p.booking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { link: { ownerId: "host1" }, linkId: "l1", status: "Confirmed", startTime: { gte: NOW } },
      }),
    );
    await listHostBookings("host1", { includePast: true, includeCancelled: true, now: NOW });
    expect(p.booking.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { link: { ownerId: "host1" }, status: { in: ["Confirmed", "Cancelled"] } } }),
    );
  });
});

describe("member guests", () => {
  const oh = { kind: "OfficeHours", seats: 3, durations: [30] };
  const meetingRow = (over: Record<string, unknown> = {}) => ({
    meetingUrl: "https://meet.google.com/abc",
    title: "General meeting with Grace Hopper",
    guestEmails: [],
    participantUserIds: ["g1"],
    ...over,
  });

  it("puts a signed-in guest on the meeting as a participant instead of an email guest", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow({ guestUserId: "g1" }));
    await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    expect(createScheduledMeeting).toHaveBeenCalledWith(
      expect.objectContaining({ scope: { type: "UserList", participantUserIds: ["g1"] }, guestEmails: [] }),
    );
  });

  it("keeps an anonymous guest, or the host booking their own link, as an email guest", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow());
    await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    expect(createScheduledMeeting).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: { type: "None" }, guestEmails: ["grace@example.edu"] }),
    );

    p.booking.findUnique.mockResolvedValue(bookingRow({ guestUserId: "host1" }));
    await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    expect(createScheduledMeeting).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: { type: "None" }, guestEmails: ["grace@example.edu"] }),
    );
  });

  it("adds a member to an office hours meeting's participants and keeps the others", async () => {
    p.booking.findUnique.mockResolvedValue(bookingRow({ guestUserId: "g2" }, oh));
    p.booking.findFirst.mockResolvedValue({ scheduledMeetingId: "m-shared" });
    p.scheduledMeeting.findUnique.mockResolvedValue({
      title: "General meeting",
      durationMinutes: 30,
      selectedAt: START,
      guestEmails: ["first@example.edu"],
      participantUserIds: ["g1"],
      status: "Confirmed",
      meetingUrl: null,
    });
    await verifyAndConfirm({ bookingId: "b1", code: "123456", now: NOW });
    expect(updateScheduledMeeting).toHaveBeenCalledWith(
      "m-shared",
      "host1",
      expect.objectContaining({
        scope: { type: "UserList", participantUserIds: ["g1", "g2"] },
        guestEmails: ["first@example.edu"],
      }),
    );
  });

  it("keeps the member on the meeting when a one on one booking moves", async () => {
    const row = bookingRow({ status: "Confirmed", heldUntil: null, codeHash: null, guestUserId: "g1", scheduledMeetingId: "m1", scheduledMeeting: meetingRow() });
    p.booking.findUnique.mockResolvedValueOnce(row).mockResolvedValueOnce({ ...row, startTime: OTHER_START });
    vi.mocked(loadSlots).mockResolvedValue(open(OTHER_START));
    await rescheduleBooking({ token: "t", start: OTHER_START.toISOString(), now: NOW });
    expect(updateScheduledMeeting).toHaveBeenCalledWith(
      "m1",
      "host1",
      expect.objectContaining({ scope: { type: "UserList", participantUserIds: ["g1"] } }),
    );
  });

  it("takes only the leaving member off a shared office hours meeting", async () => {
    const row = bookingRow({ status: "Confirmed", heldUntil: null, codeHash: null, guestUserId: "g1", scheduledMeetingId: "m1", scheduledMeeting: meetingRow() }, oh);
    p.booking.findUnique.mockResolvedValueOnce(row).mockResolvedValueOnce({ ...row, status: "Cancelled" });
    p.booking.count.mockResolvedValue(1);
    p.scheduledMeeting.findUnique.mockResolvedValue({
      title: "General meeting",
      durationMinutes: 30,
      selectedAt: START,
      guestEmails: ["other@example.edu"],
      participantUserIds: ["g1", "g2"],
    });
    await cancelBookingByGuest({ token: "t", now: NOW });
    expect(cancelScheduledMeeting).not.toHaveBeenCalled();
    expect(updateScheduledMeeting).toHaveBeenCalledWith(
      "m1",
      "host1",
      expect.objectContaining({
        scope: { type: "UserList", participantUserIds: ["g2"] },
        guestEmails: ["other@example.edu"],
      }),
    );
  });
});

describe("syncBookingsToMeeting", () => {
  beforeEach(() => {
    p.booking.updateMany.mockResolvedValue({ count: 1 });
    p.booking.findMany.mockResolvedValue([]);
  });
  it("moves the meeting's confirmed bookings to its current time and length", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue({ status: "Confirmed", selectedAt: START, durationMinutes: 45 });
    await syncBookingsToMeeting("m1", "host1");
    expect(p.booking.updateMany).toHaveBeenCalledWith({
      where: {
        scheduledMeetingId: "m1",
        status: "Confirmed",
        OR: [{ startTime: { not: START } }, { durationMinutes: { not: 45 } }],
      },
      data: { startTime: START, durationMinutes: 45 },
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it("cancels the confirmed bookings of a cancelled meeting as the host", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue({ status: "Cancelled", selectedAt: START, durationMinutes: 30 });
    p.booking.findMany.mockResolvedValue([{ id: "b1", linkId: "l1" }]);
    await syncBookingsToMeeting("m1", "host1");
    expect(p.booking.findMany).toHaveBeenCalledWith({
      where: { scheduledMeetingId: "m1", status: "Confirmed" },
      select: { id: true, linkId: true },
    });
    expect(p.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", status: "Confirmed" },
      data: expect.objectContaining({ status: "Cancelled", cancelledBy: "Host" }),
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "booking.cancelled",
      entityId: "b1",
      actor: { kind: "member", userId: "host1" },
      data: { linkId: "l1", by: "Host" },
    });
  });

  it("emits nothing for a booking another cancel already took", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValue({ status: "Cancelled", selectedAt: START, durationMinutes: 30 });
    p.booking.findMany.mockResolvedValue([{ id: "b1", linkId: "l1" }]);
    p.booking.updateMany.mockResolvedValue({ count: 0 });
    await syncBookingsToMeeting("m1", "host1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("leaves bookings alone for a missing or unscheduled meeting", async () => {
    p.scheduledMeeting.findUnique.mockResolvedValueOnce(null);
    await syncBookingsToMeeting("m1", "host1");
    p.scheduledMeeting.findUnique.mockResolvedValueOnce({ status: "Searching", selectedAt: null, durationMinutes: 30 });
    await syncBookingsToMeeting("m1", "host1");
    expect(p.booking.updateMany).not.toHaveBeenCalled();
  });
});
