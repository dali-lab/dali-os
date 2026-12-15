import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
// Availability comes from each member's DALI OS calendar. By default every
// interviewer's calendar is free for the whole window (every fixture here is);
// a test narrows it with setCalendarFree.
vi.mock("~/hiring/lib/interview-availability.server", () => ({ interviewerCalendars: vi.fn() }));
vi.mock("~/rooms/lib/rooms.server", () => ({
  createRoomBooking: vi.fn(),
  cancelRoomBooking: vi.fn(),
  getRoomSchedule: vi.fn(),
  blockedBy: vi.fn(),
}));
vi.mock("~/hiring/lib/interview-emails", () => ({
  sendReassignmentEmails: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/hiring/lib/interview-notifications", () => ({
  notifyInterviewAssigned: vi.fn().mockResolvedValue(undefined),
}));

import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { sendReassignmentEmails } from "~/hiring/lib/interview-emails";
import { notifyInterviewAssigned } from "~/hiring/lib/interview-notifications";
import { interviewerCalendars } from "~/hiring/lib/interview-availability.server";
import { createRoomBooking, getRoomSchedule, blockedBy } from "~/rooms/lib/rooms.server";

const ALWAYS_FREE = [{ startTime: new Date("2000-01-01T00:00:00Z"), endTime: new Date("2100-01-01T00:00:00Z") }];
let calendarFree: Map<string, { startTime: Date; endTime: Date }[]> = new Map();
function setCalendarFree(userId: string, free: { startTime: Date; endTime: Date }[]) {
  calendarFree.set(userId, free);
}
import {
  isInterviewerFree,
  generateCandidateSlots,
  computeAvailableSlots,
  explainAvailableSlots,
  assignInterviewers,
  availabilityByInterview,
  reassignInterviewer,
} from "~/hiring/lib/scheduling";
import { zonedDayStartUtc } from "~/lib/timezone";

const mockPrisma = prisma as unknown as {
  interviewConfig: { findUnique: ReturnType<typeof vi.fn> };
  cycleInterviewer: { findMany: ReturnType<typeof vi.fn> };
  interviewAssignment: {
    findMany: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  interview: {
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
  // Ensure nested model accessors exist on the auto-mock
  if (!mockPrisma.interviewConfig) (mockPrisma as any).interviewConfig = { findUnique: vi.fn() };
  if (!mockPrisma.cycleInterviewer) (mockPrisma as any).cycleInterviewer = { findMany: vi.fn() };
  if (!mockPrisma.interviewAssignment)
    (mockPrisma as any).interviewAssignment = {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    };
  if (!mockPrisma.interview) (mockPrisma as any).interview = { create: vi.fn(), update: vi.fn() };
  if (!mockPrisma.$transaction) (mockPrisma as any).$transaction = vi.fn();
  // Booking reads calendars before its transaction, via the global client.
  mockPrisma.interviewConfig.findUnique.mockResolvedValue({});
  mockPrisma.cycleInterviewer.findMany.mockResolvedValue([]);
  (mockPrisma as any).interview.findUnique = vi.fn().mockResolvedValue({ applicationCycleId: "cycle1" });
  calendarFree = new Map();
  vi.mocked(interviewerCalendars).mockImplementation(async () => ({
    get: (userId: string) => ({
      hasCalendar: true,
      hasWorkingHours: true,
      available: calendarFree.get(userId) ?? ALWAYS_FREE,
    }),
  }) as any);
});

// ─── isInterviewerFree ─────────────────────────────────────────────────────────

describe("isInterviewerFree", () => {
  const slotStart = new Date("2026-04-15T14:00:00Z");
  const slotEnd = new Date("2026-04-15T14:30:00Z");

  it("returns true when availability covers slot and no conflicts", () => {
    const reviewer = {
      cycleInterviewerId: "r1",
      userId: "m1",
      domainId: "d1",
      availability: [
        { startTime: new Date("2026-04-15T13:00:00Z"), endTime: new Date("2026-04-15T17:00:00Z") },
      ],
      bookedIntervals: [],
    };
    expect(isInterviewerFree(reviewer, slotStart, slotEnd)).toBe(true);
  });

  it("returns false when no availability block covers the slot", () => {
    const reviewer = {
      cycleInterviewerId: "r1",
      userId: "m1",
      domainId: "d1",
      availability: [
        { startTime: new Date("2026-04-15T15:00:00Z"), endTime: new Date("2026-04-15T17:00:00Z") },
      ],
      bookedIntervals: [],
    };
    expect(isInterviewerFree(reviewer, slotStart, slotEnd)).toBe(false);
  });

  it("returns false when availability only partially covers the slot", () => {
    const reviewer = {
      cycleInterviewerId: "r1",
      userId: "m1",
      domainId: "d1",
      availability: [
        { startTime: new Date("2026-04-15T14:00:00Z"), endTime: new Date("2026-04-15T14:20:00Z") },
      ],
      bookedIntervals: [],
    };
    expect(isInterviewerFree(reviewer, slotStart, slotEnd)).toBe(false);
  });

  it("returns false when a booked interval overlaps the slot", () => {
    const reviewer = {
      cycleInterviewerId: "r1",
      userId: "m1",
      domainId: "d1",
      availability: [
        { startTime: new Date("2026-04-15T13:00:00Z"), endTime: new Date("2026-04-15T17:00:00Z") },
      ],
      bookedIntervals: [
        { start: new Date("2026-04-15T14:15:00Z"), end: new Date("2026-04-15T15:00:00Z") },
      ],
    };
    expect(isInterviewerFree(reviewer, slotStart, slotEnd)).toBe(false);
  });

  it("returns true when booked interval ends exactly at slot start (no overlap)", () => {
    const reviewer = {
      cycleInterviewerId: "r1",
      userId: "m1",
      domainId: "d1",
      availability: [
        { startTime: new Date("2026-04-15T13:00:00Z"), endTime: new Date("2026-04-15T17:00:00Z") },
      ],
      bookedIntervals: [
        { start: new Date("2026-04-15T13:00:00Z"), end: new Date("2026-04-15T14:00:00Z") },
      ],
    };
    expect(isInterviewerFree(reviewer, slotStart, slotEnd)).toBe(true);
  });

  it("returns true when booked interval starts exactly at slot end (no overlap)", () => {
    const reviewer = {
      cycleInterviewerId: "r1",
      userId: "m1",
      domainId: "d1",
      availability: [
        { startTime: new Date("2026-04-15T13:00:00Z"), endTime: new Date("2026-04-15T17:00:00Z") },
      ],
      bookedIntervals: [
        { start: new Date("2026-04-15T14:30:00Z"), end: new Date("2026-04-15T15:30:00Z") },
      ],
    };
    expect(isInterviewerFree(reviewer, slotStart, slotEnd)).toBe(true);
  });

  it("returns false with empty availability", () => {
    const reviewer = {
      cycleInterviewerId: "r1",
      userId: "m1",
      domainId: "d1",
      availability: [],
      bookedIntervals: [],
    };
    expect(isInterviewerFree(reviewer, slotStart, slotEnd)).toBe(false);
  });
});

// ─── generateCandidateSlots ─────────────────────────────────────────────────

describe("generateCandidateSlots", () => {
  // No fake timers — they break Intl.DateTimeFormat timezone handling.
  // Use dates far in the future so the "slotStart > new Date()" filter passes.

  // NOTE: start/end dates use T04:00:00Z (midnight EDT) so that
  // toLocaleDateString("en-CA", { timeZone: "America/New_York" }) resolves
  // to the intended calendar day (midnight UTC is still the previous evening in ET).

  it("generates slots within business hours on weekdays", () => {
    const start = new Date("2030-04-15T04:00:00Z"); // Monday midnight ET
    const end = new Date("2030-04-16T03:59:59Z");

    const slots = generateCandidateSlots(start, end, 9, 10, 30, "America/New_York");

    expect(slots.length).toBeGreaterThan(0);

    for (const slot of slots) {
      const localDay = new Date(slot.toLocaleString("en-US", { timeZone: "America/New_York" })).getDay();
      expect(localDay).not.toBe(0); // not Sunday
      expect(localDay).not.toBe(6); // not Saturday
    }
  });

  const ET = "America/New_York";
  const dates = (slots: Date[]) => [
    ...new Set(slots.map((d) => d.toLocaleDateString("en-CA", { timeZone: ET }))),
  ];

  it("keeps the last day of a window that crosses the fall clock change", () => {
    const start = zonedDayStartUtc(2030, 10, 31, ET); // Thu, still EDT
    const end = zonedDayStartUtc(2030, 11, 8, ET); // Fri, now EST
    const slots = generateCandidateSlots(start, end, 9, 10, 30, ET);
    expect(dates(slots)).toEqual([
      "2030-10-31",
      "2030-11-01",
      "2030-11-04",
      "2030-11-05",
      "2030-11-06",
      "2030-11-07",
      "2030-11-08",
    ]);
  });

  it("keeps the last day of a window that crosses the spring clock change", () => {
    const start = zonedDayStartUtc(2031, 3, 6, ET); // Thu, still EST
    const end = zonedDayStartUtc(2031, 3, 14, ET); // Fri, now EDT
    const slots = generateCandidateSlots(start, end, 9, 10, 30, ET);
    expect(dates(slots)).toEqual([
      "2031-03-06",
      "2031-03-07",
      "2031-03-10",
      "2031-03-11",
      "2031-03-12",
      "2031-03-13",
      "2031-03-14",
    ]);
  });

  it("offers each slot once and on the wall clock across a clock change", () => {
    const start = zonedDayStartUtc(2030, 11, 1, ET);
    const end = zonedDayStartUtc(2030, 11, 4, ET);
    const slots = generateCandidateSlots(start, end, 9, 10, 30, ET);
    expect(new Set(slots.map((d) => d.getTime())).size).toBe(slots.length);
    expect(slots[0].toISOString()).toBe("2030-11-01T13:00:00.000Z"); // Fri 9:00 EDT
    expect(slots[slots.length - 3].toISOString()).toBe("2030-11-04T14:00:00.000Z"); // Mon 9:00 EST
  });

  it("skips weekends", () => {
    const start = new Date("2030-04-20T04:00:00Z"); // Saturday midnight ET
    const end = new Date("2030-04-22T03:59:59Z");   // through Sunday

    const slots = generateCandidateSlots(start, end, 9, 17, 30, "America/New_York");
    expect(slots).toHaveLength(0);
  });

  it("generates slots at 15-minute increments", () => {
    const start = new Date("2030-04-15T04:00:00Z"); // Monday midnight ET
    const end = new Date("2030-04-16T03:59:59Z");

    const slots = generateCandidateSlots(start, end, 9, 18, 30, "America/New_York");
    expect(slots.length).toBeGreaterThan(1);

    for (let i = 1; i < slots.length; i++) {
      const diff = slots[i].getTime() - slots[i - 1].getTime();
      expect(diff).toBe(15 * 60_000);
    }
  });

  it("does not generate slots that end after dayEndHour", () => {
    const start = new Date("2030-04-15T04:00:00Z"); // Monday midnight ET
    const end = new Date("2030-04-16T03:59:59Z");

    const slots = generateCandidateSlots(start, end, 9, 18, 30, "America/New_York");
    expect(slots.length).toBeGreaterThan(0);

    for (const slot of slots) {
      const slotEnd = new Date(slot.getTime() + 30 * 60_000);
      const localEnd = new Date(slotEnd.toLocaleString("en-US", { timeZone: "America/New_York" }));
      const endHour = localEnd.getHours();
      const endMin = localEnd.getMinutes();
      expect(endHour < 18 || (endHour === 18 && endMin === 0)).toBe(true);
    }
  });

  it("spans multiple days", () => {
    const start = new Date("2030-04-15T04:00:00Z"); // Monday midnight ET
    const end = new Date("2030-04-17T03:59:59Z");   // through Tuesday

    const slots = generateCandidateSlots(start, end, 9, 18, 30, "America/New_York");

    const days = new Set(slots.map((s) =>
      new Date(s.toLocaleString("en-US", { timeZone: "America/New_York" })).getDate()
    ));
    expect(days.size).toBe(2);
  });
});

// ─── computeAvailableSlots ──────────────────────────────────────────────────

describe("computeAvailableSlots", () => {
  // No fake timers — vi.useFakeTimers() breaks Intl.DateTimeFormat timezone
  // handling which parseTzDateTime depends on. Use dates far in the future
  // so the "slotStart > new Date()" filter always passes.

  it("returns empty when no interview config exists", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue(null);
    const slots = await computeAvailableSlots("cycle1", "interviews", ["domain1"]);
    expect(slots).toEqual([]);
  });

  it("reads the round's own settings and interviewer roster", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({
      slotDurationMinutes: 30,
      bufferMinutes: 0,
      dayStartHour: 9,
      dayEndHour: 10,
      interviewStartDate: new Date("2030-04-15T04:00:00Z"),
      interviewEndDate: new Date("2030-04-16T03:59:59Z"),
      timezone: "America/New_York",
      bookingNoticeHours: 0,
      rooms: [],
    });
    await computeAvailableSlots("cycle1", "iv2", ["domain1"]);
    expect(mockPrisma.interviewConfig.findUnique.mock.calls[0][0].where).toEqual({
      applicationCycleId_interviewRoundId: { applicationCycleId: "cycle1", interviewRoundId: "iv2" },
    });
    expect(mockPrisma.cycleInterviewer.findMany.mock.calls[0][0].where).toEqual({
      applicationCycleId: "cycle1",
      interviewRoundId: "iv2",
    });
  });

  it("returns slots where both in-domain and cross-domain reviewers are free", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({
      slotDurationMinutes: 30,
      bufferMinutes: 0,
      dayStartHour: 9,
      dayEndHour: 10,
      interviewStartDate: new Date("2030-04-15T04:00:00Z"), // Monday midnight ET
      interviewEndDate: new Date("2030-04-16T03:59:59Z"),
      timezone: "America/New_York",
    });

    // One in-domain reviewer, one cross-domain reviewer, both available all day
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([
      {
        id: "r1",
        userId: "m1",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
      {
        id: "r2",
        userId: "m2",
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
    ]);

    const slots = await computeAvailableSlots("cycle1", "interviews", ["domain1"]);
    expect(slots.length).toBeGreaterThan(0);

    // Each slot should be 30 minutes
    for (const slot of slots) {
      const diff = new Date(slot.endTime).getTime() - new Date(slot.startTime).getTime();
      expect(diff).toBe(30 * 60_000);
    }
  });

  it("returns empty when the cycle has a single interviewer", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({
      slotDurationMinutes: 30,
      bufferMinutes: 0,
      dayStartHour: 9,
      dayEndHour: 10,
      interviewStartDate: new Date("2030-04-15T04:00:00Z"),
      interviewEndDate: new Date("2030-04-16T03:59:59Z"),
      timezone: "America/New_York",
    });

    // Only in-domain reviewers, no cross-domain
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([
      {
        id: "r1",
        userId: "m1",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
    ]);

    const slots = await computeAvailableSlots("cycle1", "interviews", ["domain1"]);
    expect(slots).toEqual([]);
  });

  it("treats a cross-row conflict as a member-level conflict (Mira double-book)", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({
      slotDurationMinutes: 30,
      bufferMinutes: 0,
      dayStartHour: 9,
      dayEndHour: 10,
      interviewStartDate: new Date("2030-04-15T04:00:00Z"),
      interviewEndDate: new Date("2030-04-16T03:59:59Z"),
      timezone: "America/New_York",
    });

    // Mira has two rows (Eng + Design). Her Eng row holds a 9:00 interview.
    // Her Design row has no assignments, but member-level aggregation should
    // treat her as busy at 9:00 for cross-domain purposes too. With a
    // single-domain cross-domain peer absent, there should be no available
    // slot at 9:00 — only at 9:30 (after the conflict clears).
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([
      {
        id: "r-mira-eng",
        userId: "mira",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [
          {
            interview: {
              startTime: new Date("2030-04-15T13:00:00Z"), // 9:00 EDT
              endTime: new Date("2030-04-15T13:30:00Z"),
            },
          },
        ],
      },
      {
        id: "r-mira-design",
        userId: "mira", // same member
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [], // empty at the row level
      },
      {
        id: "r-bob",
        userId: "bob",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
    ]);

    // Need an in-domain interviewer for domain1 (Bob or Mira-eng) AND a
    // cross-domain interviewer for domain-other (only Mira-design). At 9:00
    // Mira is busy under her Eng row, and member-level aggregation should
    // propagate that to her Design row — no slot.
    const slots = await computeAvailableSlots("cycle1", "interviews", ["domain1"]);
    const at9 = slots.find((s) => s.startTime === new Date("2030-04-15T13:00:00Z").toISOString());
    expect(at9).toBeUndefined();
    // 9:30 should still work — Mira is free by then.
    const at930 = slots.find((s) => s.startTime === new Date("2030-04-15T13:30:00Z").toISOString());
    expect(at930).toBeDefined();
  });

  // Regression for #436: a slot is only "available" if there exist two
  // DISTINCT humans — one free in-domain and one free cross-domain. When the
  // sole free in-domain row and sole free cross-domain row belong to the
  // same member, the slot must not appear (assignInterviewers would reject
  // it as "No cross-domain interviewer available for this slot").
  it("does not surface slots where the only in-domain and cross-domain free rows are the same human", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({
      slotDurationMinutes: 30,
      bufferMinutes: 0,
      dayStartHour: 9,
      dayEndHour: 10,
      interviewStartDate: new Date("2030-04-15T04:00:00Z"),
      interviewEndDate: new Date("2030-04-16T03:59:59Z"),
      timezone: "America/New_York",
    });

    // Mira is the only interviewer in the cycle, cross-listed under Eng and
    // Design. She'd be the only candidate for both seats — booking would
    // fail with "No cross-domain interviewer available" — so no slot should
    // be produced.
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([
      {
        id: "r-mira-eng",
        userId: "mira",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
      {
        id: "r-mira-design",
        userId: "mira",
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
    ]);

    const slots = await computeAvailableSlots("cycle1", "interviews", ["domain1"]);
    expect(slots).toEqual([]);
  });

  it("surfaces a slot when the cross-domain row's member differs from the in-domain row's member", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({
      slotDurationMinutes: 30,
      bufferMinutes: 0,
      dayStartHour: 9,
      dayEndHour: 10,
      interviewStartDate: new Date("2030-04-15T04:00:00Z"),
      interviewEndDate: new Date("2030-04-16T03:59:59Z"),
      timezone: "America/New_York",
    });

    // Bob covers the in-domain seat; Mira's Design row covers the
    // cross-domain seat. Two distinct humans → the 9:00 slot is available.
    // (Mira's Eng row is also in-domain-free but irrelevant here.)
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([
      {
        id: "r-bob",
        userId: "bob",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
      {
        id: "r-mira-eng",
        userId: "mira",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
      {
        id: "r-mira-design",
        userId: "mira",
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2030-04-15T00:00:00Z"), endTime: new Date("2030-04-15T23:59:59Z") },
        ],
        interviewAssignments: [],
      },
    ]);

    const slots = await computeAvailableSlots("cycle1", "interviews", ["domain1"]);
    const at9 = slots.find((s) => s.startTime === new Date("2030-04-15T13:00:00Z").toISOString());
    expect(at9).toBeDefined();
  });
});

// ─── assignInterviewers ────────────────────────────────────────────────────────

describe("assignInterviewers", () => {
  it("picks the least-scheduled reviewers and creates an interview", async () => {
    const createdInterview = {
      id: "int1",
      applicationId: "app1",
      applicationCycleId: "cycle1",
      startTime: new Date("2026-04-13T14:00:00Z"),
      endTime: new Date("2026-04-13T14:30:00Z"),
      status: "Scheduled",
      assignments: [
        { cycleInterviewerId: "r1", role: "InDomain", status: "Active" },
        { cycleInterviewerId: "r2", role: "CrossDomain", status: "Active" },
      ],
    };

    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const fullInterviewers = [
        {
          id: "r1",
          userId: "m1",
          domainId: "domain1",
          availabilityBlocks: [
            { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
          ],
          interviewAssignments: [
            { interview: { startTime: new Date("2026-04-12T10:00:00Z"), endTime: new Date("2026-04-12T10:30:00Z") } },
          ],
        },
        {
          id: "r1-busy",
          userId: "m-busy",
          domainId: "domain1",
          availabilityBlocks: [
            { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
          ],
          interviewAssignments: [
            { interview: { startTime: new Date("2026-04-12T10:00:00Z"), endTime: new Date("2026-04-12T10:30:00Z") } },
            { interview: { startTime: new Date("2026-04-12T11:00:00Z"), endTime: new Date("2026-04-12T11:30:00Z") } },
            { interview: { startTime: new Date("2026-04-12T12:00:00Z"), endTime: new Date("2026-04-12T12:30:00Z") } },
          ],
        },
        {
          id: "r2",
          userId: "m2",
          domainId: "domain-other",
          availabilityBlocks: [
            { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
          ],
          interviewAssignments: [],
        },
      ];
      const findManyMock = vi.fn()
        .mockResolvedValueOnce(fullInterviewers.map((i) => ({ id: i.id })))
        .mockResolvedValueOnce(fullInterviewers);
      const tx = {
        interviewConfig: {
          findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }),
        },
        cycleInterviewer: { findMany: findManyMock },
        interview: {
          create: vi.fn().mockResolvedValue(createdInterview),
        },
        $executeRaw: vi.fn().mockResolvedValue(0),
      };
      return fn(tx);
    });

    const result = await assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
      new Date("2026-04-13T14:00:00Z"),
      new Date("2026-04-13T14:30:00Z"),
      undefined,
      "online",
      { userId: "applicant1" },
    );

    expect(result.id).toBe("int1");
    expect(result.assignments).toHaveLength(2);
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      type: "hiring.interview.scheduled",
      entityId: "int1",
      actor: { kind: "member", userId: "applicant1" },
      data: { cycleId: "cycle1", domainApplicationId: "app1", interviewRoundId: "interviews", mode: "online" },
      auditMetadata: { startTime: "2026-04-13T14:00:00.000Z" },
      request: undefined,
    });
  });

  it("emits as the system when no actor is given", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) =>
      fn({
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValue([
            { id: "r1", userId: "m1", domainId: "domain1", interviewAssignments: [] },
            { id: "r2", userId: "m2", domainId: "domain-other", interviewAssignments: [] },
          ]),
        },
        interview: {
          create: vi.fn().mockResolvedValue({
            id: "int1",
            assignments: [{ id: "x" }, { id: "y" }],
          }),
        },
        $executeRaw: vi.fn().mockResolvedValue(0),
      }),
    );
    await assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
      new Date("2026-04-13T14:00:00Z"),
      new Date("2026-04-13T14:30:00Z"),
    );
    expect(emit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ actor: { kind: "system" } }));
  });

  describe("serialization conflicts", () => {
    const conflict = Object.assign(new Error("write conflict"), { code: "P2034" });
    const book = () =>
      assignInterviewers("cycle1", "interviews", "app1", ["domain1"], new Date("2026-04-13T14:00:00Z"), new Date("2026-04-13T14:30:00Z"));

    it("reruns the booking on a fresh transaction after a serialization conflict", async () => {
      mockPrisma.$transaction
        .mockRejectedValueOnce(conflict)
        .mockRejectedValueOnce(conflict)
        .mockResolvedValueOnce({ id: "int1" });
      await expect(book()).resolves.toEqual({ id: "int1" });
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(3);
    });

    it("gives up after four conflicting attempts", async () => {
      mockPrisma.$transaction.mockRejectedValue(conflict);
      await expect(book()).rejects.toBe(conflict);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(4);
    });

    it("does not retry other errors", async () => {
      const unique = Object.assign(new Error("dup"), { code: "P2002" });
      mockPrisma.$transaction.mockRejectedValue(unique);
      await expect(book()).rejects.toBe(unique);
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    });
  });

  it("throws when no interview config exists", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewConfig: { findUnique: vi.fn().mockResolvedValue(null) },
      };
      return fn(tx);
    });

    await expect(
      assignInterviewers("cycle1", "interviews", "app1", ["domain1"], new Date(), new Date()),
    ).rejects.toThrow("No interview config for this round");
  });

  it("throws a clear error when the cycle has no interviewers configured", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValueOnce([]),
        },
        $executeRaw: vi.fn().mockResolvedValue(0),
      };
      return fn(tx);
    });

    await expect(
      assignInterviewers(
        "cycle1",
        "interviews",
        "app1",
        ["domain1"],
        new Date("2026-04-13T14:00:00Z"),
        new Date("2026-04-13T14:30:00Z"),
      ),
    ).rejects.toThrow("No interviewers have been configured for this cycle. Contact the hiring lead.");
  });

  it("throws when no in-domain reviewer is available", async () => {
    const onlyCrossDomain = [
      {
        id: "r2",
        userId: "m2",
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [],
      },
    ];
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi.fn()
            .mockResolvedValueOnce(onlyCrossDomain.map((i) => ({ id: i.id })))
            .mockResolvedValueOnce(onlyCrossDomain),
        },
        $executeRaw: vi.fn().mockResolvedValue(0),
      };
      return fn(tx);
    });

    await expect(
      assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
        new Date("2026-04-13T14:00:00Z"),
        new Date("2026-04-13T14:30:00Z"),
      ),
    ).rejects.toThrow("No in-domain interviewer available");
  });

  it("does not place the same human in both in-domain and cross-domain seats", async () => {
    // Mira is the only in-domain candidate (domain1) and also appears under a
    // Design row (domain-other). Without Fix A, the scheduler would pick
    // Mira-eng as in-domain AND Mira-design as cross-domain. Fix A rejects
    // this by excluding Mira's userId from the cross-domain pool —
    // and since she's the only cross-domain option, the booking must fail.
    const twoMiraRows = [
      {
        id: "r-mira-eng",
        userId: "mira",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [],
      },
      {
        id: "r-mira-design",
        userId: "mira",
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [],
      },
    ];
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi
            .fn()
            .mockResolvedValueOnce(twoMiraRows.map((i) => ({ id: i.id })))
            .mockResolvedValueOnce(twoMiraRows),
        },
        $executeRaw: vi.fn().mockResolvedValue(0),
      };
      return fn(tx);
    });

    await expect(
      assignInterviewers(
        "cycle1",
        "interviews",
        "app1",
        ["domain1"],
        new Date("2026-04-13T14:00:00Z"),
        new Date("2026-04-13T14:30:00Z"),
      ),
    ).rejects.toThrow("No cross-domain interviewer available");
  });

  it("load-balances per human, not per row, when a member spans two domains", async () => {
    // Mira has two rows. Her Eng row already holds 3 past interviews. Bob has
    // one. For a new Eng applicant, per-row counting would tie-break Mira-eng
    // (count=3) against Bob-eng (count=1) and pick Bob. Per-human counting
    // sees Mira total = 3 and Bob total = 1 — same outcome, but member-level
    // counting ensures we don't get fooled by split totals.
    const capturedCreate = vi.fn().mockImplementation((args) => ({
      id: "int1",
      ...args.data,
      assignments: args.data.assignments.create.map((a: any, idx: number) => ({ id: `a${idx}`, ...a })),
    }));
    const interviewers = [
      {
        id: "r-mira-eng",
        userId: "mira",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [
          { interview: { startTime: new Date("2026-04-10T10:00:00Z"), endTime: new Date("2026-04-10T10:30:00Z") } },
          { interview: { startTime: new Date("2026-04-10T11:00:00Z"), endTime: new Date("2026-04-10T11:30:00Z") } },
          { interview: { startTime: new Date("2026-04-10T12:00:00Z"), endTime: new Date("2026-04-10T12:30:00Z") } },
        ],
      },
      {
        id: "r-bob",
        userId: "bob",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [
          { interview: { startTime: new Date("2026-04-10T10:00:00Z"), endTime: new Date("2026-04-10T10:30:00Z") } },
        ],
      },
      {
        id: "r-cross",
        userId: "pat",
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [],
      },
    ];
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi.fn()
            .mockResolvedValueOnce(interviewers.map((i) => ({ id: i.id })))
            .mockResolvedValueOnce(interviewers),
        },
        interview: { create: capturedCreate },
        $executeRaw: vi.fn().mockResolvedValue(0),
      };
      return fn(tx);
    });

    await assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
      new Date("2026-04-13T14:00:00Z"),
      new Date("2026-04-13T14:30:00Z"),
    );

    // Pick should be Bob (count=1), not Mira (count=3)
    const createArgs = capturedCreate.mock.calls[0][0];
    const inDomain = createArgs.data.assignments.create.find((a: any) => a.role === "InDomain");
    expect(inDomain.cycleInterviewerId).toBe("r-bob");
  });

  // Regression for #258: a constraint failure inside the nested
  // interview.create write must propagate so the surrounding $transaction rolls
  // back, leaving no Interview row behind. The function must not attempt any
  // compensating cleanup writes — rollback handles it.
  it("rejects and performs no compensating writes when interview.create fails", async () => {
    const interviewers = [
      {
        id: "r1",
        userId: "m1",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [],
      },
      {
        id: "r2",
        userId: "m2",
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [],
      },
    ];
    const interviewCreate = vi.fn().mockRejectedValue(
      Object.assign(new Error("Unique constraint failed"), { code: "P2002" }),
    );
    const interviewUpdate = vi.fn();
    const assignmentCreate = vi.fn();
    const assignmentUpdate = vi.fn();
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi.fn()
            .mockResolvedValueOnce(interviewers.map((i) => ({ id: i.id })))
            .mockResolvedValueOnce(interviewers),
        },
        interview: { create: interviewCreate, update: interviewUpdate },
        interviewAssignment: { create: assignmentCreate, update: assignmentUpdate },
        $executeRaw: vi.fn().mockResolvedValue(0),
      };
      return fn(tx);
    });

    await expect(
      assignInterviewers(
        "cycle1",
        "interviews",
        "app1",
        ["domain1"],
        new Date("2026-04-13T14:00:00Z"),
        new Date("2026-04-13T14:30:00Z"),
      ),
    ).rejects.toThrow("Unique constraint failed");

    expect(interviewCreate).toHaveBeenCalledTimes(1);
    expect(interviewUpdate).not.toHaveBeenCalled();
    expect(assignmentCreate).not.toHaveBeenCalled();
    expect(assignmentUpdate).not.toHaveBeenCalled();
  });

  // Defense-in-depth for #258: if a future refactor splits the nested write
  // and leaves the Interview without its two assignments, the post-create
  // length check must throw so the surrounding transaction rolls back.
  it("throws when interview.create returns fewer than two assignments", async () => {
    const interviewers = [
      {
        id: "r1",
        userId: "m1",
        domainId: "domain1",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [],
      },
      {
        id: "r2",
        userId: "m2",
        domainId: "domain-other",
        availabilityBlocks: [
          { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
        ],
        interviewAssignments: [],
      },
    ];
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi.fn()
            .mockResolvedValueOnce(interviewers.map((i) => ({ id: i.id })))
            .mockResolvedValueOnce(interviewers),
        },
        interview: {
          create: vi.fn().mockResolvedValue({
            id: "int1",
            assignments: [
              { cycleInterviewerId: "r1", role: "InDomain", status: "Active" },
            ],
          }),
        },
        $executeRaw: vi.fn().mockResolvedValue(0),
      };
      return fn(tx);
    });

    await expect(
      assignInterviewers(
        "cycle1",
        "interviews",
        "app1",
        ["domain1"],
        new Date("2026-04-13T14:00:00Z"),
        new Date("2026-04-13T14:30:00Z"),
      ),
    ).rejects.toThrow("Interview created without expected assignments");
  });

  // ─── in-person room booking ──────────────────────────────────────────────

  const freeInDomain = {
    id: "r1",
    userId: "m1",
    domainId: "domain1",
    availabilityBlocks: [
      { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
    ],
    interviewAssignments: [],
  };
  const freeCrossDomain = {
    id: "r2",
    userId: "m2",
    domainId: "domain-other",
    availabilityBlocks: [
      { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
    ],
    interviewAssignments: [],
  };

  function inPersonTx(rooms: { id: string; name: string }[], capturedCreate: ReturnType<typeof vi.fn>) {
    const interviewers = [freeInDomain, freeCrossDomain];
    return {
      interviewConfig: {
        findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15, rooms }),
      },
      cycleInterviewer: {
        findMany: vi.fn()
          .mockResolvedValueOnce(interviewers.map((i) => ({ id: i.id })))
          .mockResolvedValueOnce(interviewers),
      },
      interview: { create: capturedCreate },
      $executeRaw: vi.fn().mockResolvedValue(0),
    };
  }

  it("books a room via createRoomBooking with source Interview and the cycle id", async () => {
    vi.mocked(createRoomBooking).mockResolvedValue({
      ok: true,
      value: { id: "booking1", start: new Date(), end: new Date() },
    });
    const capturedCreate = vi.fn().mockImplementation((args: any) => ({
      id: "int1",
      ...args.data,
      assignments: args.data.assignments.create.map((a: any, idx: number) => ({ id: `a${idx}`, ...a })),
    }));
    const tx = inPersonTx([{ id: "roomA", name: "Pod Appa" }], capturedCreate);
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(tx));

    await assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
      new Date("2026-04-13T14:00:00Z"),
      new Date("2026-04-13T14:30:00Z"),
      undefined,
      "in-person",
    );

    expect(createRoomBooking).toHaveBeenCalledWith(
      expect.objectContaining({ roomId: "roomA", source: "Interview", applicationCycleId: "cycle1" }),
      tx,
    );
    const createArgs = capturedCreate.mock.calls[0][0];
    expect(createArgs.data.roomId).toBe("roomA");
    expect(createArgs.data.roomBookingId).toBe("booking1");
  });

  it("falls through to the second room when the first returns ok:false", async () => {
    vi.mocked(createRoomBooking)
      .mockResolvedValueOnce({ ok: false, error: "Room is already booked", status: 409 })
      .mockResolvedValueOnce({ ok: true, value: { id: "booking2", start: new Date(), end: new Date() } });
    const capturedCreate = vi.fn().mockImplementation((args: any) => ({
      id: "int1",
      ...args.data,
      assignments: args.data.assignments.create.map((a: any, idx: number) => ({ id: `a${idx}`, ...a })),
    }));
    const tx = inPersonTx(
      [{ id: "roomA", name: "Pod Appa" }, { id: "roomB", name: "Pod Momo" }],
      capturedCreate,
    );
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(tx));

    await assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
      new Date("2026-04-13T14:00:00Z"),
      new Date("2026-04-13T14:30:00Z"),
      undefined,
      "in-person",
    );

    expect(createRoomBooking).toHaveBeenCalledTimes(2);
    const createArgs = capturedCreate.mock.calls[0][0];
    expect(createArgs.data.roomBookingId).toBe("booking2");
  });

  it("throws when every room is taken", async () => {
    vi.mocked(createRoomBooking).mockResolvedValue({
      ok: false,
      error: "Room is already booked",
      status: 409,
    });
    const capturedCreate = vi.fn();
    const tx = inPersonTx(
      [{ id: "roomA", name: "Pod Appa" }, { id: "roomB", name: "Pod Momo" }],
      capturedCreate,
    );
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(tx));

    await expect(
      assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
        new Date("2026-04-13T14:00:00Z"),
        new Date("2026-04-13T14:30:00Z"),
        undefined,
        "in-person",
      ),
    ).rejects.toThrow("No interview room available at this time");
    expect(capturedCreate).not.toHaveBeenCalled();
  });

  it("throws when the config has no rooms", async () => {
    const capturedCreate = vi.fn();
    const tx = inPersonTx([], capturedCreate);
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(tx));

    await expect(
      assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
        new Date("2026-04-13T14:00:00Z"),
        new Date("2026-04-13T14:30:00Z"),
        undefined,
        "in-person",
      ),
    ).rejects.toThrow("This cycle has no interview rooms set up");
    expect(createRoomBooking).not.toHaveBeenCalled();
    expect(capturedCreate).not.toHaveBeenCalled();
  });

  it("never calls createRoomBooking in online mode", async () => {
    const capturedCreate = vi.fn().mockImplementation((args: any) => ({
      id: "int1",
      ...args.data,
      assignments: args.data.assignments.create.map((a: any, idx: number) => ({ id: `a${idx}`, ...a })),
    }));
    const tx = inPersonTx([{ id: "roomA", name: "Pod Appa" }], capturedCreate);
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(tx));

    await assignInterviewers("cycle1", "interviews", "app1", ["domain1"],
      new Date("2026-04-13T14:00:00Z"),
      new Date("2026-04-13T14:30:00Z"),
    );

    expect(createRoomBooking).not.toHaveBeenCalled();
    const createArgs = capturedCreate.mock.calls[0][0];
    expect(createArgs.data.roomId).toBeNull();
    expect(createArgs.data.roomBookingId).toBeNull();
  });
});

// ─── reassignInterviewer ───────────────────────────────────────────────────────

describe("reassignInterviewer", () => {
  it("replaces a declined reviewer with the next best candidate", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewAssignment: {
          findUnique: vi.fn().mockResolvedValue({
            id: "a1",
            role: "InDomain",
            cycleInterviewer: { id: "r1", userId: "m1", domainId: "domain1" },
            interview: {
              id: "int1",
              applicationCycleId: "cycle1",
              startTime: new Date("2026-04-13T14:00:00Z"),
              endTime: new Date("2026-04-13T14:30:00Z"),
              domainApplicationId: "da1",
              domainApplication: {
                domain: { id: "domain1" },
              },
              assignments: [
                { cycleInterviewerId: "r1" },
                { cycleInterviewerId: "r3" },
              ],
            },
            cycleInterviewerId: "r1",
          }),
          findMany: vi.fn().mockResolvedValue([
            { cycleInterviewer: { userId: "m1" } },
            { cycleInterviewer: { userId: "m3" } },
          ]),
          update: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({ id: "a2", cycleInterviewerId: "r2" }),
        },
        interviewConfig: {
          findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }),
        },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: "r2",
              userId: "m2",
              domainId: "domain1",
              availabilityBlocks: [
                { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
              ],
              interviewAssignments: [],
            },
          ]),
        },
        interview: {
          update: vi.fn(),
        },
      };
      return fn(tx);
    });

    const result = await reassignInterviewer("int1", "a1", { userId: "decliner" });
    expect(result.reassigned).toBe(true);
    expect(result.newInterviewerId).toBe("r2");
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({
      type: "hiring.interview.declined",
      entityId: "int1",
      actor: { kind: "member", userId: "decliner" },
      data: expect.objectContaining({ declinedAssignmentId: "a1", newAssignmentId: "a2" }),
    }));
    // Names the decliner directly: their assignment is no longer Active by now.
    expect(sendReassignmentEmails).toHaveBeenCalledWith("int1", "da1", "r1", "r2");
    expect(notifyInterviewAssigned).toHaveBeenCalledWith({ assignmentIds: ["a2"] });
  });

  it("does not pick a different row for the same human as replacement", async () => {
    // Mira declines under her Design row. She also has an Eng row. The
    // reassigner filters by member id, so her Eng row must be rejected as a
    // replacement even though it's technically a different CycleInterviewer.
    // With no other candidates, the reassignment throws and the transaction
    // rolls back — the declining assignment remains Active.
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewAssignment: {
          findUnique: vi.fn().mockResolvedValue({
            id: "a1",
            role: "CrossDomain",
            cycleInterviewer: { id: "r-mira-design", userId: "mira", domainId: "domain-other" },
            interview: {
              id: "int1",
              applicationCycleId: "cycle1",
              startTime: new Date("2026-04-13T14:00:00Z"),
              endTime: new Date("2026-04-13T14:30:00Z"),
              domainApplication: {
                domain: { id: "domain1" },
              },
            },
          }),
          findMany: vi.fn().mockResolvedValue([
            { cycleInterviewer: { userId: "mira" } },
          ]),
          update: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({}),
        },
        interviewConfig: {
          findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }),
        },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValue([
            // Mira's Eng row — same human, excluded by existingMemberIds.
            {
              id: "r-mira-eng",
              userId: "mira",
              domainId: "domain1",
              availabilityBlocks: [
                { startTime: new Date("2026-04-13T13:00:00Z"), endTime: new Date("2026-04-13T17:00:00Z") },
              ],
              interviewAssignments: [],
            },
          ]),
        },
        interview: { update: vi.fn() },
      };
      return fn(tx);
    });

    await expect(reassignInterviewer("int1", "a1")).rejects.toThrow(
      "No replacement interviewer available",
    );
  });

  it("throws 'No replacement interviewer available' when no replacement found", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewAssignment: {
          findUnique: vi.fn().mockResolvedValue({
            id: "a1",
            role: "InDomain",
            cycleInterviewer: { id: "r1", userId: "m1", domainId: "domain1" },
            interview: {
              id: "int1",
              applicationCycleId: "cycle1",
              startTime: new Date("2026-04-13T14:00:00Z"),
              endTime: new Date("2026-04-13T14:30:00Z"),
              domainApplication: {
                domain: { id: "domain1" },
              },
            },
          }),
          findMany: vi.fn().mockResolvedValue([
            { cycleInterviewer: { userId: "m1" } },
          ]),
          update: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({}),
        },
        interviewConfig: {
          findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }),
        },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValue([]), // no candidates
        },
        interview: { update: vi.fn() },
      };
      return fn(tx);
    });

    await expect(reassignInterviewer("int1", "a1")).rejects.toThrow(
      "No replacement interviewer available",
    );
    expect(sendReassignmentEmails).not.toHaveBeenCalled();
    expect(notifyInterviewAssigned).not.toHaveBeenCalled();
  });

  it("throws when assignment not found", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) => {
      const tx = {
        interviewAssignment: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
      };
      return fn(tx);
    });

    await expect(reassignInterviewer("int1", "missing")).rejects.toThrow("Assignment not found");
  });
});

// ─── explainAvailableSlots ─────────────────────────────────────────────────────

describe("availabilityByInterview", () => {
  const interview = {
    id: "int1",
    startTime: new Date("2027-01-04T15:00:00Z"),
    endTime: new Date("2027-01-04T15:30:00Z"),
  };
  const rosterRow = (id: string, userId: string, domainId: string, booked?: [string, string]) => ({
    id,
    userId,
    domainId,
    interviewAssignments: booked
      ? [{ interview: { startTime: new Date(booked[0]), endTime: new Date(booked[1]) } }]
      : [],
  });

  beforeEach(() => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({ bufferMinutes: 15 });
  });

  it("marks someone busy when their calendar doesn't cover the slot", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([rosterRow("a", "u1", "pm"), rosterRow("b", "u2", "pm")]);
    setCalendarFree("u2", []);

    const availability = await availabilityByInterview("cycle1", "interviews", [interview]);

    expect(availability.get("int1")).toEqual({ u1: "free", u2: "busy" });
  });

  it("marks someone busy when their free time covers only part of the slot", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([rosterRow("a", "u1", "pm")]);
    setCalendarFree("u1", [{ startTime: new Date("2027-01-04T15:15:00Z"), endTime: new Date("2027-01-04T17:00:00Z") }]);

    const availability = await availabilityByInterview("cycle1", "interviews", [interview]);

    expect(availability.get("int1")).toEqual({ u1: "busy" });
  });

  it("marks someone booked when another interview falls inside the buffer", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([
      rosterRow("a", "u1", "pm", ["2027-01-04T15:35:00Z", "2027-01-04T16:05:00Z"]),
      rosterRow("b", "u2", "pm", ["2027-01-04T15:45:00Z", "2027-01-04T16:15:00Z"]),
    ]);

    const availability = await availabilityByInterview("cycle1", "interviews", [interview]);

    expect(availability.get("int1")).toEqual({ u1: "booked", u2: "free" });
  });

  it("reports booked over busy, so a double booking can't be overridden", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([
      rosterRow("a", "u1", "pm", ["2027-01-04T15:00:00Z", "2027-01-04T15:30:00Z"]),
    ]);
    setCalendarFree("u1", []);

    const availability = await availabilityByInterview("cycle1", "interviews", [interview]);

    expect(availability.get("int1")).toEqual({ u1: "booked" });
  });

  it("marks someone with neither a calendar nor working hours as no-calendar", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([rosterRow("a", "u1", "pm"), rosterRow("b", "u2", "pm")]);
    vi.mocked(interviewerCalendars).mockImplementation(async () => ({
      get: (userId: string) =>
        userId === "u1"
          ? { hasCalendar: false, hasWorkingHours: false, available: [] }
          : { hasCalendar: false, hasWorkingHours: true, available: [] },
    }) as any);

    const availability = await availabilityByInterview("cycle1", "interviews", [interview]);

    expect(availability.get("int1")).toEqual({ u1: "no-calendar", u2: "busy" });
  });

  it("counts a booking on a member's other domain row, and lists them once", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([
      rosterRow("a", "u1", "pm", ["2027-01-04T15:00:00Z", "2027-01-04T15:30:00Z"]),
      rosterRow("b", "u1", "data"),
      rosterRow("c", "u2", "pm"),
      rosterRow("d", "u2", "data"),
    ]);

    const availability = await availabilityByInterview("cycle1", "interviews", [interview]);

    expect(availability.get("int1")).toEqual({ u1: "booked", u2: "free" });
  });

  it("answers each interview at its own time", async () => {
    const later = { id: "int2", startTime: new Date("2027-01-04T18:00:00Z"), endTime: new Date("2027-01-04T18:30:00Z") };
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([rosterRow("a", "u1", "pm")]);
    setCalendarFree("u1", [{ startTime: new Date("2027-01-04T17:00:00Z"), endTime: new Date("2027-01-04T19:00:00Z") }]);

    const availability = await availabilityByInterview("cycle1", "interviews", [interview, later]);

    expect(availability.get("int1")).toEqual({ u1: "busy" });
    expect(availability.get("int2")).toEqual({ u1: "free" });
  });

  it("returns nothing when the round has no config", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue(null);

    const availability = await availabilityByInterview("cycle1", "interviews", [interview]);

    expect(availability.size).toBe(0);
  });
});

describe("explainAvailableSlots", () => {
  const oneDayConfig = {
    slotDurationMinutes: 30,
    bufferMinutes: 0,
    dayStartHour: 9,
    dayEndHour: 10,
    bookingNoticeHours: 12,
    interviewStartDate: new Date("2030-04-15T04:00:00Z"), // Monday midnight ET
    interviewEndDate: new Date("2030-04-15T04:00:00Z"),
    timezone: "America/New_York",
    rooms: [{ id: "room1", name: "Pod Appa" }],
  };
  const inDomain = { id: "r1", userId: "m1", domainId: "domain1", interviewAssignments: [] };
  const crossDomain = { id: "r2", userId: "m2", domainId: "domain-other", interviewAssignments: [] };

  beforeEach(() => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue(oneDayConfig);
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([inDomain, crossDomain]);
    vi.mocked(getRoomSchedule).mockResolvedValue([]);
    vi.mocked(blockedBy).mockReturnValue(true);
  });

  it("reports no blocker alongside the slots when a pair and a room line up", async () => {
    const result = await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person");
    expect(result.blocker).toBeNull();
    expect(result.slots.length).toBeGreaterThan(0);
    expect(result.bookingNoticeHours).toBe(12);
    expect(await computeAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).toEqual(result.slots);
  });

  it("reports no-config when the cycle has no interview window", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue(null);
    expect(await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).toMatchObject({ slots: [], blocker: "no-config" });
  });

  it("reports no-rooms for in-person mode only", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({ ...oneDayConfig, rooms: [] });
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("no-rooms");
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "online")).blocker).toBeNull();
  });

  it("reports no-candidates when the whole window is in the past", async () => {
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({
      ...oneDayConfig,
      interviewStartDate: new Date("2020-04-13T04:00:00Z"),
      interviewEndDate: new Date("2020-04-13T04:00:00Z"),
    });
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("no-candidates");
  });

  it("reports no-interviewers when the cycle has none", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([]);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("no-interviewers");
  });

  it("reports no-in-domain-interviewer when nobody interviews for the applicant's domain", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([crossDomain, { ...crossDomain, id: "r3", userId: "m3" }]);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("no-in-domain-interviewer");
  });

  it("pairs two in-domain interviewers when every interviewer is in the applicant's domain", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([inDomain, { ...inDomain, id: "r3", userId: "m3" }]);
    const result = await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person");
    expect(result.blocker).toBeNull();
    expect(result.slots.length).toBeGreaterThan(0);
  });

  it("reports one-interviewer when the cycle's rows all belong to one person", async () => {
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([inDomain, { ...crossDomain, userId: "m1" }]);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("one-interviewer");
  });

  it("still needs a cross-domain interviewer once the cycle has one", async () => {
    setCalendarFree("m2", []);
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([inDomain, { ...inDomain, id: "r3", userId: "m3" }, crossDomain]);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("cross-domain-never-free");
  });

  it("reports in-domain-never-free when the in-domain interviewer's calendar is full", async () => {
    setCalendarFree("m1", []);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("in-domain-never-free");
  });

  it("reports cross-domain-never-free when the cross-domain interviewer's calendar is full", async () => {
    setCalendarFree("m2", []);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("cross-domain-never-free");
  });

  it("reports no-pair when the two are free at different times", async () => {
    setCalendarFree("m1", [{ startTime: new Date("2030-04-15T13:00:00Z"), endTime: new Date("2030-04-15T13:30:00Z") }]);
    setCalendarFree("m2", [{ startTime: new Date("2030-04-15T13:30:00Z"), endTime: new Date("2030-04-15T14:00:00Z") }]);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("no-pair");
  });

  it("reports no-pair when the only free in-domain and cross-domain rows are the same person", async () => {
    setCalendarFree("m3", []);
    mockPrisma.cycleInterviewer.findMany.mockResolvedValue([inDomain, { ...crossDomain, userId: "m1" }, { ...crossDomain, id: "r3", userId: "m3" }]);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("no-pair");
  });

  it("reports rooms-busy when every room is booked whenever a pair is free", async () => {
    vi.mocked(getRoomSchedule).mockResolvedValue([
      { start: new Date("2030-04-15T00:00:00Z"), end: new Date("2030-04-16T00:00:00Z") },
    ] as any);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBe("rooms-busy");
  });

  it("ignores room items blockedBy says this cycle may book over", async () => {
    vi.mocked(getRoomSchedule).mockResolvedValue([
      { start: new Date("2030-04-15T00:00:00Z"), end: new Date("2030-04-16T00:00:00Z") },
    ] as any);
    vi.mocked(blockedBy).mockReturnValue(false);
    expect((await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).blocker).toBeNull();
  });

  it("reports booking-notice when the only open times are inside the notice", async () => {
    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    do day.setUTCDate(day.getUTCDate() + 1);
    while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
    mockPrisma.interviewConfig.findUnique.mockResolvedValue({
      ...oneDayConfig,
      timezone: "UTC",
      bookingNoticeHours: 24 * 7,
      interviewStartDate: day,
      interviewEndDate: day,
    });
    expect(await explainAvailableSlots("cycle1", "interviews", ["domain1"], "in-person")).toMatchObject({ slots: [], blocker: "booking-notice" });
  });
});

// ─── single-domain pools ───────────────────────────────────────────────────────

describe("single-domain interviewer pools", () => {
  const monday2 = new Date("2026-04-13T14:00:00Z");
  const monday230 = new Date("2026-04-13T14:30:00Z");
  const rows = [
    { id: "r1", userId: "m1", domainId: "domain1", interviewAssignments: [] },
    { id: "r2", userId: "m2", domainId: "domain1", interviewAssignments: [] },
  ];

  it("books two in-domain interviewers when nobody from another domain is on the cycle", async () => {
    const create = vi.fn().mockResolvedValue({
      id: "int1",
      assignments: [{ role: "InDomain" }, { role: "CrossDomain" }],
    });
    mockPrisma.$transaction.mockImplementation(async (fn: any) =>
      fn({
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15, rooms: [] }) },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValueOnce(rows.map((r) => ({ id: r.id }))).mockResolvedValueOnce(rows),
        },
        interview: { create },
        $executeRaw: vi.fn().mockResolvedValue(0),
      }),
    );

    await assignInterviewers("cycle1", "interviews", "app1", ["domain1"], monday2, monday230);

    const created = create.mock.calls[0][0].data.assignments.create;
    expect(created.map((a: any) => a.role)).toEqual(["InDomain", "CrossDomain"]);
    expect(new Set(created.map((a: any) => a.cycleInterviewerId)).size).toBe(2);
  });

  it("refuses to seat the same person twice in a single-domain pool", async () => {
    const onePerson = [rows[0], { ...rows[1], userId: "m1" }];
    mockPrisma.$transaction.mockImplementation(async (fn: any) =>
      fn({
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15, rooms: [] }) },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValueOnce(onePerson.map((r) => ({ id: r.id }))).mockResolvedValueOnce(onePerson),
        },
        interview: { create: vi.fn() },
        $executeRaw: vi.fn().mockResolvedValue(0),
      }),
    );
    await expect(assignInterviewers("cycle1", "interviews", "app1", ["domain1"], monday2, monday230)).rejects.toThrow(
      "No second interviewer available for this slot",
    );
  });

  it("replaces the second seat with another in-domain interviewer in a single-domain pool", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) =>
      fn({
        interviewAssignment: {
          findUnique: vi.fn().mockResolvedValue({
            id: "a2",
            role: "CrossDomain",
            cycleInterviewer: { id: "r2", userId: "m2", domainId: "domain1" },
            interview: {
              id: "int1",
              applicationCycleId: "cycle1",
              startTime: monday2,
              endTime: monday230,
              domainApplication: { domain: { id: "domain1" } },
            },
          }),
          findMany: vi.fn().mockResolvedValue([{ cycleInterviewer: { userId: "m1" } }, { cycleInterviewer: { userId: "m2" } }]),
          update: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({ cycleInterviewerId: "r3" }),
        },
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValue([...rows, { id: "r3", userId: "m3", domainId: "domain1", interviewAssignments: [] }]),
        },
        interview: { update: vi.fn() },
      }),
    );

    const result = await reassignInterviewer("int1", "a2");
    expect(result.reassigned).toBe(true);
    expect(result.newInterviewerId).toBe("r3");
  });

  it("keeps the second seat cross-domain when the cycle has interviewers from another domain", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) =>
      fn({
        interviewAssignment: {
          findUnique: vi.fn().mockResolvedValue({
            id: "a2",
            role: "CrossDomain",
            cycleInterviewer: { id: "r9", userId: "m9", domainId: "domain-other" },
            interview: {
              id: "int1",
              applicationCycleId: "cycle1",
              startTime: monday2,
              endTime: monday230,
              domainApplication: { domain: { id: "domain1" } },
            },
          }),
          findMany: vi.fn().mockResolvedValue([{ cycleInterviewer: { userId: "m1" } }, { cycleInterviewer: { userId: "m9" } }]),
          update: vi.fn().mockResolvedValue({}),
          create: vi.fn().mockResolvedValue({}),
        },
        interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
        cycleInterviewer: {
          findMany: vi.fn().mockResolvedValue([...rows, { id: "r9", userId: "m9", domainId: "domain-other", interviewAssignments: [] }]),
        },
        interview: { update: vi.fn() },
      }),
    );
    await expect(reassignInterviewer("int1", "a2")).rejects.toThrow("No replacement interviewer available");
  });
});
