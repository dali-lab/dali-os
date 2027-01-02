import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { isCycleAdmin } from "~/lib/roles";
import { emit } from "~/lib/events/emit.server";
import {
  isEventCheckInOpen,
  setEventBroadcast,
  setEventCheckInOpen,
  selfCheckInToEvent,
  markEventAttendance,
  createHiringEvent,
  updateHiringEvent,
  deleteHiringEvent,
  listHiringEvents,
  getEventRoster,
  getHiringEventEngagement,
} from "~/hiring/lib/hiring-events.server";

const mockPrisma = prisma as unknown as {
  hiringEvent: Record<string, ReturnType<typeof vi.fn>>;
  hiringEventAttendance: Record<string, ReturnType<typeof vi.fn>>;
  application: Record<string, ReturnType<typeof vi.fn>>;
  user: Record<string, ReturnType<typeof vi.fn>>;
  $transaction: ReturnType<typeof vi.fn>;
};

const CYCLE_ID = "cycle-1";
const EVENT_ID = "event-1";
const ACTOR_ID = "actor-1";
const USER_ID = "user-1";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCycleAdmin).mockResolvedValue(true);
  mockPrisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma));
});

describe("isEventCheckInOpen", () => {
  const endsAt = new Date("2026-10-14T20:00:00Z");

  it("is closed when checkInOpenAt is null", () => {
    expect(isEventCheckInOpen({ endsAt, checkInOpenAt: null }, new Date("2026-10-14T19:00:00Z"))).toBe(
      false,
    );
  });

  it("is open before the event ends", () => {
    expect(
      isEventCheckInOpen(
        { endsAt, checkInOpenAt: new Date("2026-10-14T19:00:00Z") },
        new Date("2026-10-14T19:30:00Z"),
      ),
    ).toBe(true);
  });

  it("stays open through the 30-minute grace window", () => {
    expect(
      isEventCheckInOpen(
        { endsAt, checkInOpenAt: new Date("2026-10-14T19:00:00Z") },
        new Date("2026-10-14T20:29:00Z"),
      ),
    ).toBe(true);
  });

  it("closes once the grace window passes", () => {
    expect(
      isEventCheckInOpen(
        { endsAt, checkInOpenAt: new Date("2026-10-14T19:00:00Z") },
        new Date("2026-10-14T20:31:00Z"),
      ),
    ).toBe(false);
  });
});

describe("setEventBroadcast", () => {
  it("404s when the event doesn't exist", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue(null);
    expect(await setEventBroadcast({ eventId: EVENT_ID, on: true, actorId: ACTOR_ID })).toEqual({
      error: "Event not found",
      status: 404,
    });
  });

  it("403s when the actor isn't the cycle admin", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID, checkInOpenAt: new Date() });
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    expect(await setEventBroadcast({ eventId: EVENT_ID, on: true, actorId: ACTOR_ID })).toEqual({
      error: "Forbidden",
      status: 403,
    });
  });

  it("refuses to broadcast while check-in is closed", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID, checkInOpenAt: null });
    const result = await setEventBroadcast({ eventId: EVENT_ID, on: true, actorId: ACTOR_ID });
    expect(result).toEqual({ error: "Open check-in before showing it on the displays", status: 400 });
    expect(mockPrisma.hiringEvent.update).not.toHaveBeenCalled();
  });

  it("stamps broadcastAt when switching on and audits", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID, checkInOpenAt: new Date() });
    mockPrisma.hiringEvent.update.mockResolvedValue({});
    expect(await setEventBroadcast({ eventId: EVENT_ID, on: true, actorId: ACTOR_ID })).toEqual({ ok: true });
    expect(mockPrisma.hiringEvent.update).toHaveBeenCalledWith({
      where: { id: EVENT_ID },
      data: { broadcastAt: expect.any(Date) },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.broadcast_started",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: ACTOR_ID },
      data: { cycleId: CYCLE_ID },
      request: undefined,
    });
  });

  it("clears broadcastAt when switching off, even with check-in closed", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID, checkInOpenAt: null });
    mockPrisma.hiringEvent.update.mockResolvedValue({});
    expect(await setEventBroadcast({ eventId: EVENT_ID, on: false, actorId: ACTOR_ID })).toEqual({ ok: true });
    expect(mockPrisma.hiringEvent.update).toHaveBeenCalledWith({
      where: { id: EVENT_ID },
      data: { broadcastAt: null },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.broadcast_stopped",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: ACTOR_ID },
      data: { cycleId: CYCLE_ID },
      request: undefined,
    });
  });
});

describe("setEventCheckInOpen", () => {
  it("404s when the event doesn't exist", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue(null);
    const result = await setEventCheckInOpen({ eventId: EVENT_ID, open: true, actorId: ACTOR_ID });
    expect(result).toEqual({ error: "Event not found", status: 404 });
  });

  it("403s when the actor isn't the cycle admin", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    const result = await setEventCheckInOpen({ eventId: EVENT_ID, open: true, actorId: ACTOR_ID });
    expect(result).toEqual({ error: "Forbidden", status: 403 });
  });

  it("stamps checkInOpenAt when opening and audits", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    mockPrisma.hiringEvent.update.mockResolvedValue({});
    const result = await setEventCheckInOpen({ eventId: EVENT_ID, open: true, actorId: ACTOR_ID });
    expect(result).toEqual({ ok: true });
    expect(mockPrisma.hiringEvent.update).toHaveBeenCalledWith({
      where: { id: EVENT_ID },
      data: { checkInOpenAt: expect.any(Date) },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.check_in_opened",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: ACTOR_ID },
      data: { cycleId: CYCLE_ID },
      request: undefined,
    });
  });

  it("clears checkInOpenAt when closing and audits", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    mockPrisma.hiringEvent.update.mockResolvedValue({});
    await setEventCheckInOpen({ eventId: EVENT_ID, open: false, actorId: ACTOR_ID });
    expect(mockPrisma.hiringEvent.update).toHaveBeenCalledWith({
      where: { id: EVENT_ID },
      data: { checkInOpenAt: null },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.check_in_closed",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: ACTOR_ID },
      data: { cycleId: CYCLE_ID },
      request: undefined,
    });
  });
});

describe("selfCheckInToEvent", () => {
  it("404s when the event doesn't exist", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue(null);
    const result = await selfCheckInToEvent({ eventId: EVENT_ID, userId: USER_ID });
    expect(result).toEqual({ error: "Event not found", status: 404 });
  });

  it("403s when check-in is closed", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({
      id: EVENT_ID,
      endsAt: new Date("2026-10-14T20:00:00Z"),
      checkInOpenAt: null,
    });
    const result = await selfCheckInToEvent({ eventId: EVENT_ID, userId: USER_ID });
    expect(result).toEqual({ error: "Check-in isn't open for this event", status: 403 });
  });

  it("reports alreadyPresent without re-marking", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({
      id: EVENT_ID,
      endsAt: new Date("2099-01-01T00:00:00Z"),
      checkInOpenAt: new Date(),
    });
    mockPrisma.hiringEventAttendance.findUnique.mockResolvedValue({ id: "att-1" });
    const result = await selfCheckInToEvent({ eventId: EVENT_ID, userId: USER_ID });
    expect(result).toEqual({ ok: true, alreadyPresent: true });
    expect(mockPrisma.hiringEventAttendance.upsert).not.toHaveBeenCalled();
  });

  it("marks present as self (markedByUserId null) and audits", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({
      id: EVENT_ID,
      applicationCycleId: CYCLE_ID,
      endsAt: new Date("2099-01-01T00:00:00Z"),
      checkInOpenAt: new Date(),
    });
    mockPrisma.hiringEventAttendance.findUnique.mockResolvedValue(null);
    mockPrisma.hiringEventAttendance.upsert.mockResolvedValue({});
    const result = await selfCheckInToEvent({ eventId: EVENT_ID, userId: USER_ID });
    expect(result).toEqual({ ok: true, alreadyPresent: false });
    expect(mockPrisma.hiringEventAttendance.upsert).toHaveBeenCalledWith({
      where: { eventId_userId: { eventId: EVENT_ID, userId: USER_ID } },
      create: { eventId: EVENT_ID, userId: USER_ID, markedByUserId: null },
      update: {},
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.checked_in",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: USER_ID },
      data: { cycleId: CYCLE_ID },
      request: undefined,
    });
  });
});

describe("markEventAttendance", () => {
  beforeEach(() => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
  });

  it("403s when the actor isn't the cycle admin", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    const result = await markEventAttendance({
      eventId: EVENT_ID,
      actorId: ACTOR_ID,
      userId: USER_ID,
      present: true,
    });
    expect(result).toEqual({ error: "Forbidden", status: 403 });
  });

  it("upserts with markedByUserId = actorId when present", async () => {
    mockPrisma.hiringEventAttendance.upsert.mockResolvedValue({});
    const result = await markEventAttendance({
      eventId: EVENT_ID,
      actorId: ACTOR_ID,
      userId: USER_ID,
      present: true,
    });
    expect(result).toEqual({ ok: true });
    expect(mockPrisma.hiringEventAttendance.upsert).toHaveBeenCalledWith({
      where: { eventId_userId: { eventId: EVENT_ID, userId: USER_ID } },
      create: { eventId: EVENT_ID, userId: USER_ID, markedByUserId: ACTOR_ID },
      update: { markedByUserId: ACTOR_ID, markedAt: expect.any(Date) },
    });
  });

  it("deletes the attendance row when absent", async () => {
    mockPrisma.hiringEventAttendance.deleteMany.mockResolvedValue({ count: 1 });
    const result = await markEventAttendance({
      eventId: EVENT_ID,
      actorId: ACTOR_ID,
      userId: USER_ID,
      present: false,
    });
    expect(result).toEqual({ ok: true });
    expect(mockPrisma.hiringEventAttendance.deleteMany).toHaveBeenCalledWith({
      where: { eventId: EVENT_ID, userId: USER_ID },
    });
  });

  it("audits the mark", async () => {
    mockPrisma.hiringEventAttendance.upsert.mockResolvedValue({});
    await markEventAttendance({ eventId: EVENT_ID, actorId: ACTOR_ID, userId: USER_ID, present: true });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.attendance_marked",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: ACTOR_ID },
      data: { cycleId: CYCLE_ID, userId: USER_ID, present: true },
      request: undefined,
    });
  });
});

describe("createHiringEvent", () => {
  const BASE = {
    cycleId: CYCLE_ID,
    actorId: ACTOR_ID,
    kind: "HelpHour" as const,
    title: "Application help hour",
    startsAt: new Date("2026-10-14T20:00:00Z"),
    endsAt: new Date("2026-10-14T21:00:00Z"),
  };

  it("403s when the actor isn't the cycle admin", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    const result = await createHiringEvent(BASE);
    expect(result).toEqual({ error: "Forbidden", status: 403 });
  });

  it("rejects an empty title", async () => {
    const result = await createHiringEvent({ ...BASE, title: "   " });
    expect(result).toEqual({ error: "Title is required", status: 400 });
  });

  it("rejects endsAt at or before startsAt", async () => {
    const result = await createHiringEvent({ ...BASE, endsAt: BASE.startsAt });
    expect(result).toEqual({ error: "End time must be after start time", status: 400 });
  });

  it("creates the event and audits", async () => {
    mockPrisma.hiringEvent.create.mockResolvedValue({ id: EVENT_ID, ...BASE });
    const result = await createHiringEvent(BASE);
    expect(result).toEqual({ ok: true, event: { id: EVENT_ID, ...BASE } });
    expect(mockPrisma.hiringEvent.create).toHaveBeenCalledWith({
      data: {
        applicationCycleId: CYCLE_ID,
        kind: "HelpHour",
        title: "Application help hour",
        startsAt: BASE.startsAt,
        endsAt: BASE.endsAt,
        location: null,
        createdByUserId: ACTOR_ID,
      },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.created",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: ACTOR_ID },
      data: { cycleId: CYCLE_ID, kind: "HelpHour" },
      request: undefined,
    });
  });
});

describe("updateHiringEvent", () => {
  const EXISTING = {
    id: EVENT_ID,
    applicationCycleId: CYCLE_ID,
    title: "Old title",
    startsAt: new Date("2026-10-14T20:00:00Z"),
    endsAt: new Date("2026-10-14T21:00:00Z"),
  };

  it("404s when the event doesn't exist", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue(null);
    const result = await updateHiringEvent({ eventId: EVENT_ID, actorId: ACTOR_ID, title: "New" });
    expect(result).toEqual({ error: "Event not found", status: 404 });
  });

  it("validates against the merged fields, not just the patch", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue(EXISTING);
    const result = await updateHiringEvent({
      eventId: EVENT_ID,
      actorId: ACTOR_ID,
      startsAt: new Date("2026-10-14T22:00:00Z"), // after the existing endsAt
    });
    expect(result).toEqual({ error: "End time must be after start time", status: 400 });
  });

  it("updates only the given fields and audits", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue(EXISTING);
    mockPrisma.hiringEvent.update.mockResolvedValue({ ...EXISTING, title: "New title" });
    const result = await updateHiringEvent({
      eventId: EVENT_ID,
      actorId: ACTOR_ID,
      title: "New title",
    });
    expect(result).toEqual({ ok: true, event: { ...EXISTING, title: "New title" } });
    expect(mockPrisma.hiringEvent.update).toHaveBeenCalledWith({
      where: { id: EVENT_ID },
      data: {
        title: "New title",
        startsAt: EXISTING.startsAt,
        endsAt: EXISTING.endsAt,
      },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.updated",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: ACTOR_ID },
      data: { cycleId: CYCLE_ID },
      request: undefined,
    });
  });
});

describe("deleteHiringEvent", () => {
  it("404s when the event doesn't exist", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue(null);
    const result = await deleteHiringEvent({ eventId: EVENT_ID, actorId: ACTOR_ID });
    expect(result).toEqual({ error: "Event not found", status: 404 });
  });

  it("403s when the actor isn't the cycle admin", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    const result = await deleteHiringEvent({ eventId: EVENT_ID, actorId: ACTOR_ID });
    expect(result).toEqual({ error: "Forbidden", status: 403 });
  });

  it("deletes and audits", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    mockPrisma.hiringEvent.delete.mockResolvedValue({});
    const result = await deleteHiringEvent({ eventId: EVENT_ID, actorId: ACTOR_ID });
    expect(result).toEqual({ ok: true });
    expect(mockPrisma.hiringEvent.delete).toHaveBeenCalledWith({ where: { id: EVENT_ID } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      type: "hiring.event.deleted",
      entityId: EVENT_ID,
      actor: { kind: "member", userId: ACTOR_ID },
      data: { cycleId: CYCLE_ID },
      request: undefined,
    });
  });
});

describe("hiring event writes and events", () => {
  it("emits nothing and writes nothing when the write throws", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    mockPrisma.hiringEvent.delete.mockRejectedValue(new Error("boom"));
    await expect(deleteHiringEvent({ eventId: EVENT_ID, actorId: ACTOR_ID })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("passes the request through to the emit", async () => {
    const request = new Request("https://example.test/x");
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    mockPrisma.hiringEvent.delete.mockResolvedValue({});
    await deleteHiringEvent({ eventId: EVENT_ID, actorId: ACTOR_ID, request });
    expect(emit).toHaveBeenCalledWith(mockPrisma, expect.objectContaining({ request }));
  });

  it("emits no event for a forbidden or missing event", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValue(false);
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    await deleteHiringEvent({ eventId: EVENT_ID, actorId: ACTOR_ID });
    expect(emit).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("listHiringEvents", () => {
  it("orders by startsAt and includes the attendance count", async () => {
    mockPrisma.hiringEvent.findMany.mockResolvedValue([]);
    await listHiringEvents(CYCLE_ID);
    expect(mockPrisma.hiringEvent.findMany).toHaveBeenCalledWith({
      where: { applicationCycleId: CYCLE_ID },
      orderBy: { startsAt: "asc" },
      include: { _count: { select: { attendances: true } } },
    });
  });
});

describe("getEventRoster", () => {
  it("returns [] when the event doesn't exist", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue(null);
    expect(await getEventRoster(EVENT_ID)).toEqual([]);
  });

  it("merges applicants with attendance and flags walk-ins", async () => {
    mockPrisma.hiringEvent.findUnique.mockResolvedValue({ applicationCycleId: CYCLE_ID });
    mockPrisma.application.findMany.mockResolvedValue([
      {
        userId: "applicant-present",
        user: { firstName: "Alex", lastName: "Chen", dartmouthEmail: "alex.chen@dartmouth.edu", netId: null },
      },
      {
        userId: "applicant-absent",
        user: { firstName: "Bo", lastName: "Diaz", dartmouthEmail: null, netId: "bd123", photoUrl: "uploads/bo" },
      },
    ]);
    mockPrisma.hiringEventAttendance.findMany.mockResolvedValue([
      { userId: "applicant-present", markedAt: new Date("2026-10-14T20:05:00Z") },
      { userId: "walkin-1", markedAt: new Date("2026-10-14T20:06:00Z") },
    ]);
    mockPrisma.user.findMany.mockResolvedValue([
      { id: "walkin-1", firstName: "Casey", lastName: "Park", dartmouthEmail: null, netId: "cp456" },
    ]);

    const roster = await getEventRoster(EVENT_ID);

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["walkin-1"] } },
      select: { id: true, firstName: true, lastName: true, dartmouthEmail: true, netId: true, photoUrl: true },
    });

    const byUserId = new Map(roster.map((r) => [r.userId, r]));
    expect(byUserId.get("applicant-present")).toMatchObject({
      name: "Alex Chen",
      email: "alex.chen@dartmouth.edu",
      present: true,
      applicant: true,
    });
    expect(byUserId.get("applicant-absent")).toMatchObject({
      name: "Bo Diaz",
      email: "bd123@dartmouth.edu",
      photoUrl: "signed:uploads/bo",
      present: false,
      markedAt: null,
      applicant: true,
    });
    expect(byUserId.get("walkin-1")).toMatchObject({
      name: "Casey Park",
      email: "cp456@dartmouth.edu",
      present: true,
      applicant: false,
    });
    expect(roster).toHaveLength(3);
  });
});

describe("getHiringEventEngagement", () => {
  it("orders newest first and carries cycleId/cycleName per entry", async () => {
    mockPrisma.hiringEventAttendance.findMany.mockResolvedValue([
      {
        event: {
          id: "event-older",
          title: "Fall help hour",
          kind: "HelpHour",
          startsAt: new Date("2025-10-01T00:00:00Z"),
          endsAt: new Date("2025-10-01T01:00:00Z"),
          applicationCycleId: "cycle-prior",
          applicationCycle: { name: "25F" },
        },
      },
    ]);
    const entries = await getHiringEventEngagement(USER_ID);
    expect(mockPrisma.hiringEventAttendance.findMany).toHaveBeenCalledWith({
      where: { userId: USER_ID },
      select: expect.anything(),
      orderBy: { event: { startsAt: "desc" } },
    });
    expect(entries).toEqual([
      {
        eventId: "event-older",
        title: "Fall help hour",
        kind: "HelpHour",
        startsAt: new Date("2025-10-01T00:00:00Z"),
        endsAt: new Date("2025-10-01T01:00:00Z"),
        cycleId: "cycle-prior",
        cycleName: "25F",
      },
    ]);
  });

  it("narrows to the given cycle when cycleId is passed", async () => {
    mockPrisma.hiringEventAttendance.findMany.mockResolvedValue([]);
    await getHiringEventEngagement(USER_ID, CYCLE_ID);
    expect(mockPrisma.hiringEventAttendance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: USER_ID, event: { applicationCycleId: CYCLE_ID } },
      }),
    );
  });
});
