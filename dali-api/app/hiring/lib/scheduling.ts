import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, SYSTEM, type EventTx } from "~/lib/events/emit.server";
import { notifyInterviewAssigned } from "~/hiring/lib/interview-notifications";
import { sendReassignmentEmails } from "~/hiring/lib/interview-emails";
import { syncInterviewMeetAttendees } from "~/hiring/lib/interview-meet";
import { getZonedParts, getZonedYMD, zonedWallTimeUtc } from "~/lib/timezone";
import { interviewerCalendars, type InterviewerCalendar } from "~/hiring/lib/interview-availability.server";
import { createRoomBooking, cancelRoomBooking, getRoomSchedule, blockedBy } from "~/rooms/lib/rooms.server";
import type { SlotBlocker } from "~/hiring/lib/slot-blockers";
import { isSingleDomainPool, type InterviewerAvailability } from "~/hiring/lib/interviewer-pool";

// New-assignee notifications fire outside transactions (best-effort), so
// scheduling.ts hands callers the cycleInterviewerIds that need notifying
// and they invoke notifyInterviewAssigned after their tx commits.

// ─── Types ───────────────────────────────────────────────────────────────────

interface AvailableSlot {
  startTime: string; // ISO UTC
  endTime: string;   // ISO UTC
}

interface InterviewerFreeCheck {
  cycleInterviewerId: string;
  userId: string;
  domainId: string;
  availability: { startTime: Date; endTime: Date }[];
  bookedIntervals: { start: Date; end: Date }[]; // aggregated across ALL rows for this member; includes buffer
}

// The filter applied to every `interviewAssignments` include in this file.
// Restricts to (a) still-active assignments and (b) assignments whose parent
// interview is still active. Cancelled or Completed parents no longer
// contribute to any interviewer's booked intervals.
const ACTIVE_ASSIGNMENT_WITH_ACTIVE_INTERVIEW = {
  status: "Active" as const,
  interview: { status: "Scheduled" as const },
} satisfies Prisma.InterviewAssignmentWhereInput;

// Build per-member aggregations from a scoped findMany result. Both maps are
// cycle-scoped automatically because the input rows were already filtered by
// applicationCycleId, and interviewAssignments were filtered to Active.
function buildMemberAggregations(
  interviewers: Array<{
    userId: string;
    interviewAssignments: Array<{ interview: { startTime: Date; endTime: Date } }>;
  }>,
  bufferMinutes: number,
): { memberIntervals: Map<string, { start: Date; end: Date }[]>; memberActiveCount: Map<string, number> } {
  const memberIntervals = new Map<string, { start: Date; end: Date }[]>();
  const memberActiveCount = new Map<string, number>();
  for (const r of interviewers) {
    const intervals = r.interviewAssignments.map((a) => ({
      start: new Date(a.interview.startTime.getTime() - bufferMinutes * 60_000),
      end: new Date(a.interview.endTime.getTime() + bufferMinutes * 60_000),
    }));
    memberIntervals.set(
      r.userId,
      (memberIntervals.get(r.userId) ?? []).concat(intervals),
    );
    memberActiveCount.set(
      r.userId,
      (memberActiveCount.get(r.userId) ?? 0) + r.interviewAssignments.length,
    );
  }
  return { memberIntervals, memberActiveCount };
}

// ─── computeAvailableSlots ───────────────────────────────────────────────────
//
// Returns time windows where at least 1 in-domain interviewer AND 1 cross-domain
// interviewer are both free. Does NOT expose interviewer identities.

export async function computeAvailableSlots(
  cycleId: string,
  roundId: string,
  applicantDomainIds: string[],
  mode: "in-person" | "online" = "online",
): Promise<AvailableSlot[]> {
  return (await explainAvailableSlots(cycleId, roundId, applicantDomainIds, mode)).slots;
}

export interface SlotAvailability {
  slots: AvailableSlot[];
  /** Why `slots` is empty; null whenever there is at least one slot. */
  blocker: SlotBlocker | null;
  bookingNoticeHours: number;
}

export async function explainAvailableSlots(
  cycleId: string,
  roundId: string,
  applicantDomainIds: string[],
  mode: "in-person" | "online" = "online",
): Promise<SlotAvailability> {
  return availabilityFor(await loadSlotContext(cycleId, roundId, mode), applicantDomainIds);
}

/** Everything about a round that doesn't depend on the applicant's domains. A caller checking several domains loads this once. */
export async function loadSlotContext(
  cycleId: string,
  roundId: string,
  mode: "in-person" | "online",
) {
  const config = await prisma.interviewConfig.findUnique({
    where: { applicationCycleId_interviewRoundId: { applicationCycleId: cycleId, interviewRoundId: roundId } },
    include: { rooms: { where: { archivedAt: null }, select: { id: true, name: true } } },
  });
  if (!config) return { blocked: { slots: [], blocker: "no-config", bookingNoticeHours: 0 } as SlotAvailability };
  const { slotDurationMinutes, bufferMinutes, dayStartHour, dayEndHour, interviewStartDate, interviewEndDate, timezone, bookingNoticeHours } = config;
  const blocked = (blocker: SlotBlocker) => ({ blocked: { slots: [], blocker, bookingNoticeHours } as SlotAvailability });
  if (mode === "in-person" && config.rooms.length === 0) return blocked("no-rooms");

  const candidates = generateCandidateSlots(
    interviewStartDate,
    interviewEndDate,
    dayStartHour,
    dayEndHour,
    slotDurationMinutes,
    timezone,
  );
  if (candidates.length === 0) return blocked("no-candidates");

  // The interviewAssignments include filters out assignments whose parent
  // interview has been cancelled or completed, so those no longer block slots.
  const interviewers = await prisma.cycleInterviewer.findMany({
    where: { applicationCycleId: cycleId, interviewRoundId: roundId },
    include: {
      interviewAssignments: {
        where: ACTIVE_ASSIGNMENT_WITH_ACTIVE_INTERVIEW,
        include: { interview: true },
      },
    },
  });
  if (interviewers.length === 0) return blocked("no-interviewers");
  if (new Set(interviewers.map((r) => r.userId)).size < 2) return blocked("one-interviewer");

  // Booked intervals are aggregated per member, not per row, so a conflict on
  // one of a cross-listed member's rows blocks the other row too.
  const { memberIntervals } = buildMemberAggregations(interviewers, bufferMinutes);

  const calendars = await interviewerCalendars(interviewers.map((r) => r.userId), config);
  const interviewerChecks: InterviewerFreeCheck[] = interviewers.map((r) => ({
    cycleInterviewerId: r.id,
    userId: r.userId,
    domainId: r.domainId,
    availability: calendars.get(r.userId)?.available ?? [],
    bookedIntervals: memberIntervals.get(r.userId) ?? [],
  }));

  // For in-person mode, load each room's schedule once over the whole
  // interview window and keep only the items that would actually block a new
  // interview booking (blockedBy: interview holds don't).
  const roomSchedules = new Map<string, { start: Date; end: Date }[]>();
  if (mode === "in-person") {
    const windowStart = interviewStartDate;
    const windowEnd = new Date(interviewEndDate.getTime() + 24 * 60 * 60_000);
    const writer = { source: "Interview" as const, applicationCycleId: cycleId };
    for (const room of config.rooms) {
      const items = await getRoomSchedule(room.id, windowStart, windowEnd);
      roomSchedules.set(room.id, items.filter((item) => blockedBy(item, writer)));
    }
  }

  return { mode, rooms: config.rooms, bookingNoticeHours, slotDurationMinutes, candidates, interviewers, interviewerChecks, roomSchedules };
}

/** What applicants in these domains are offered, from `loadSlotContext`'s result. */
export function availabilityFor(
  context: Awaited<ReturnType<typeof loadSlotContext>>,
  applicantDomainIds: string[],
): SlotAvailability {
  if (context.blocked) return context.blocked;
  const { mode, rooms, bookingNoticeHours, slotDurationMinutes, candidates, interviewers, interviewerChecks, roomSchedules } = context;
  const blocked = (blocker: SlotBlocker): SlotAvailability => ({ slots: [], blocker, bookingNoticeHours });

  const isInDomain = (r: { domainId: string }) => applicantDomainIds.includes(r.domainId);
  if (!interviewers.some(isInDomain)) return blocked("no-in-domain-interviewer");
  const singleDomainPool = isSingleDomainPool(interviewers, applicantDomainIds);

  const earliestBookable = new Date(Date.now() + bookingNoticeHours * 60 * 60_000);

  const results: AvailableSlot[] = [];
  let inDomainEverFree = false;
  let crossDomainEverFree = false;
  let pairEverFree = false;
  let pairWithRoom = false;

  for (const slotStart of candidates) {
    const slotEnd = new Date(slotStart.getTime() + slotDurationMinutes * 60_000);

    // Require two distinct humans: one free in-domain, one free cross-domain.
    // assignInterviewers rejects same-human pairs (a member cross-listed in
    // two domains can't fill both seats), so a slot whose only free in-domain
    // and cross-domain rows belong to the same person would look bookable
    // here but throw at booking time.
    const inDomainFreeMembers = new Set<string>();
    const crossDomainFreeMembers = new Set<string>();
    for (const r of interviewerChecks) {
      if (!isInterviewerFree(r, slotStart, slotEnd)) continue;
      if (isInDomain(r)) {
        inDomainFreeMembers.add(r.userId);
        if (singleDomainPool) crossDomainFreeMembers.add(r.userId);
      } else {
        crossDomainFreeMembers.add(r.userId);
      }
    }
    if (inDomainFreeMembers.size > 0) inDomainEverFree = true;
    if (crossDomainFreeMembers.size > 0) crossDomainEverFree = true;

    const haveDistinctPair =
      inDomainFreeMembers.size > 0 &&
      crossDomainFreeMembers.size > 0 &&
      new Set([...inDomainFreeMembers, ...crossDomainFreeMembers]).size >= 2;
    if (!haveDistinctPair) continue;
    pairEverFree = true;

    if (mode === "in-person") {
      const anyRoomFree = rooms.some((room) => {
        const items = roomSchedules.get(room.id) ?? [];
        return !items.some((item) => item.start < slotEnd && item.end > slotStart);
      });
      if (!anyRoomFree) continue;
    }
    pairWithRoom = true;

    if (slotStart < earliestBookable) continue;

    results.push({
      startTime: slotStart.toISOString(),
      endTime: slotEnd.toISOString(),
    });
  }

  if (results.length > 0) return { slots: results, blocker: null, bookingNoticeHours };
  if (!inDomainEverFree) return blocked("in-domain-never-free");
  if (!crossDomainEverFree) return blocked("cross-domain-never-free");
  if (!pairEverFree) return blocked("no-pair");
  if (!pairWithRoom) return blocked("rooms-busy");
  return blocked("booking-notice");
}

// ─── assignInterviewers ──────────────────────────────────────────────────────
//
// Called when an applicant books a slot. Picks the least-scheduled free
// interviewer for each role (in-domain, cross-domain) and atomically creates
// the Interview + two InterviewAssignment rows.
//
// Accepts an optional `tx` parameter so callers that are already inside a
// transaction (e.g. reschedule, which cancels the old interview and creates a
// new one atomically) can compose without nesting. When called without `tx`,
// opens its own serializable transaction.

export async function assignInterviewers(
  cycleId: string,
  roundId: string,
  domainApplicationId: string,
  applicantDomainIds: string[],
  slotStart: Date,
  slotEnd: Date,
  tx?: Prisma.TransactionClient,
  mode: "in-person" | "online" = "online",
  by?: { userId: string; request?: Request },
) {
  // Read calendars before the transaction: they can mean calls to linked
  // calendar providers, which shouldn't run while interviewer rows are locked.
  const calendars = await cycleInterviewerCalendars(cycleId, roundId);
  if (tx) {
    return assignInterviewersWithTx(tx, cycleId, roundId, domainApplicationId, applicantDomainIds, slotStart, slotEnd, mode, calendars, by);
  }
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(
        (innerTx) =>
          assignInterviewersWithTx(innerTx, cycleId, roundId, domainApplicationId, applicantDomainIds, slotStart, slotEnd, mode, calendars, by),
        { isolationLevel: "Serializable" },
      );
    } catch (err) {
      // A serializable snapshot taken before the FOR UPDATE wait can abort; rerun it fresh.
      if ((err as { code?: string })?.code !== "P2034" || attempt >= SERIALIZABLE_ATTEMPTS) throw err;
    }
  }
}

const SERIALIZABLE_ATTEMPTS = 4;

/** Every interviewer on a round's roster, read from their DALI OS calendars. */
async function cycleInterviewerCalendars(cycleId: string, roundId: string): Promise<Map<string, InterviewerCalendar>> {
  const [config, rows] = await Promise.all([
    prisma.interviewConfig.findUnique({
      where: { applicationCycleId_interviewRoundId: { applicationCycleId: cycleId, interviewRoundId: roundId } },
    }),
    prisma.cycleInterviewer.findMany({
      where: { applicationCycleId: cycleId, interviewRoundId: roundId },
      select: { userId: true },
    }),
  ]);
  if (!config) return new Map();
  return interviewerCalendars(rows.map((r) => r.userId), config);
}

async function assignInterviewersWithTx(
  tx: Prisma.TransactionClient,
  cycleId: string,
  roundId: string,
  domainApplicationId: string,
  applicantDomainIds: string[],
  slotStart: Date,
  slotEnd: Date,
  mode: "in-person" | "online",
  calendars: Map<string, InterviewerCalendar>,
  by?: { userId: string; request?: Request },
) {
  const config = await tx.interviewConfig.findUnique({
    where: { applicationCycleId_interviewRoundId: { applicationCycleId: cycleId, interviewRoundId: roundId } },
    include: { rooms: { where: { archivedAt: null }, select: { id: true, name: true } } },
  });
  if (!config) throw new Error("No interview config for this round");

  const { bufferMinutes } = config;

  // Lock candidate interviewers to prevent double-booking race
  const cycleInterviewers = await tx.cycleInterviewer.findMany({
    where: { applicationCycleId: cycleId, interviewRoundId: roundId },
    select: { id: true },
  });
  if (cycleInterviewers.length === 0) {
    throw new Error("No interviewers have been configured for this cycle. Contact the hiring lead.");
  }
  const ids = cycleInterviewers.map((i) => i.id);
  await tx.$executeRaw`SELECT id FROM "CycleInterviewer" WHERE id = ANY(${ids}::text[]) FOR UPDATE`;

  const interviewers = await tx.cycleInterviewer.findMany({
    where: { applicationCycleId: cycleId, interviewRoundId: roundId },
    include: {
      interviewAssignments: {
        where: ACTIVE_ASSIGNMENT_WITH_ACTIVE_INTERVIEW,
        include: { interview: true },
      },
    },
  });

  // Aggregate booked intervals + load counts per MEMBER. A member with
  // multiple CycleInterviewer rows in this cycle shares one bookedIntervals
  // set (so cross-row conflicts are detected) and one activeCount (so
  // leastLoaded picks the actually-least-loaded human, not the
  // less-booked-in-this-particular-domain row).
  const { memberIntervals, memberActiveCount } = buildMemberAggregations(
    interviewers,
    bufferMinutes,
  );

  const checks: (InterviewerFreeCheck & { activeCount: number })[] = interviewers.map((r) => ({
    cycleInterviewerId: r.id,
    userId: r.userId,
    domainId: r.domainId,
    availability: calendars.get(r.userId)?.available ?? [],
    bookedIntervals: memberIntervals.get(r.userId) ?? [],
    activeCount: memberActiveCount.get(r.userId) ?? 0,
  }));

  // Find least-scheduled free in-domain interviewer
  const inDomainCandidates = checks
    .filter((r) => applicantDomainIds.includes(r.domainId) && isInterviewerFree(r, slotStart, slotEnd))
    .sort((a, b) => a.activeCount - b.activeCount);

  if (inDomainCandidates.length === 0) {
    throw new Error("No in-domain interviewer available for this slot");
  }

  const inDomainPick = inDomainCandidates[0];

  // Find least-scheduled free cross-domain interviewer. Exclude the chosen
  // in-domain interviewer's MEMBER (not just their row): if Mira is the
  // in-domain pick under her Eng row, her Design row must not be the
  // cross-domain pick for the same interview.
  const singleDomainPool = isSingleDomainPool(interviewers, applicantDomainIds);
  const crossDomainCandidates = checks
    .filter(
      (r) =>
        (singleDomainPool || !applicantDomainIds.includes(r.domainId)) &&
        r.userId !== inDomainPick.userId &&
        isInterviewerFree(r, slotStart, slotEnd),
    )
    .sort((a, b) => a.activeCount - b.activeCount);

  if (crossDomainCandidates.length === 0) {
    throw new Error(
      singleDomainPool
        ? "No second interviewer available for this slot"
        : "No cross-domain interviewer available for this slot",
    );
  }

  // Auto-assign a room for in-person, booking it through rooms.server so
  // /rooms and the door displays see it; null roomId/roomBookingId = Online.
  let roomId: string | null = null;
  let roomBookingId: string | null = null;
  if (mode === "in-person") {
    if (config.rooms.length === 0) {
      throw new Error("This cycle has no interview rooms set up");
    }
    for (const room of shuffle(config.rooms)) {
      const booked = await createRoomBooking(
        {
          roomId: room.id,
          userId: inDomainPick.userId,
          start: slotStart,
          end: slotEnd,
          title: "Interview",
          source: "Interview",
          applicationCycleId: cycleId,
        },
        tx,
      );
      if (booked.ok) {
        roomId = room.id;
        roomBookingId = booked.value.id;
        break;
      }
    }
    if (!roomBookingId) {
      throw new Error("No interview room available at this time");
    }
  }

  const interview = await tx.interview.create({
    data: {
      domainApplicationId,
      applicationCycleId: cycleId,
      interviewRoundId: roundId,
      startTime: slotStart,
      endTime: slotEnd,
      status: "Scheduled",
      roomId,
      roomBookingId,
      assignments: {
        create: [
          {
            cycleInterviewerId: inDomainPick.cycleInterviewerId,
            role: "InDomain",
            status: "Active",
          },
          {
            cycleInterviewerId: crossDomainCandidates[0].cycleInterviewerId,
            role: "CrossDomain",
            status: "Active",
          },
        ],
      },
    },
    include: { assignments: true },
  });

  if (interview.assignments.length !== 2) {
    throw new Error("Interview created without expected assignments");
  }

  await emit(tx as EventTx, {
    type: "hiring.interview.scheduled",
    entityId: interview.id,
    actor: by ? memberActor(by.userId) : SYSTEM,
    data: { cycleId, domainApplicationId, interviewRoundId: roundId, mode },
    auditMetadata: { startTime: slotStart.toISOString() },
    request: by?.request,
  });

  return interview;
}

// ─── availabilityByInterview ─────────────────────────────────────────────────
//
// For each interview, where each member of its round's roster stands at that
// time, by userId. Backs the leads' Reassign list.

export async function availabilityByInterview(
  cycleId: string,
  roundId: string,
  interviews: { id: string; startTime: Date; endTime: Date }[],
): Promise<Map<string, Record<string, InterviewerAvailability>>> {
  const [config, roster] = await Promise.all([
    prisma.interviewConfig.findUnique({
      where: { applicationCycleId_interviewRoundId: { applicationCycleId: cycleId, interviewRoundId: roundId } },
    }),
    prisma.cycleInterviewer.findMany({
      where: { applicationCycleId: cycleId, interviewRoundId: roundId },
      include: {
        interviewAssignments: {
          where: ACTIVE_ASSIGNMENT_WITH_ACTIVE_INTERVIEW,
          include: { interview: true },
        },
      },
    }),
  ]);
  if (!config) return new Map();

  const { memberIntervals } = buildMemberAggregations(roster, config.bufferMinutes);
  const calendars = await interviewerCalendars(roster.map((r) => r.userId), config);
  const checks: InterviewerFreeCheck[] = roster.map((r) => ({
    cycleInterviewerId: r.id,
    userId: r.userId,
    domainId: r.domainId,
    availability: calendars.get(r.userId)?.available ?? [],
    bookedIntervals: memberIntervals.get(r.userId) ?? [],
  }));

  const availabilityAt = (check: InterviewerFreeCheck, start: Date, end: Date): InterviewerAvailability => {
    if (check.bookedIntervals.some((b) => b.start < end && b.end > start)) return "booked";
    if (isInterviewerFree(check, start, end)) return "free";
    const calendar = calendars.get(check.userId);
    return calendar?.hasCalendar || calendar?.hasWorkingHours ? "busy" : "no-calendar";
  };

  return new Map(
    interviews.map((interview) => [
      interview.id,
      Object.fromEntries(
        checks.map((c) => [c.userId, availabilityAt(c, interview.startTime, interview.endTime)]),
      ),
    ]),
  );
}

// ─── reassignInterviewer ─────────────────────────────────────────────────────
//
// Atomic interviewer swap. Either finds a replacement and commits the swap
// (declining assignment → Declined, new assignment → Active) or throws
// "No replacement interviewer available" — in which case the enclosing
// serializable transaction rolls back everything, leaving the declining
// assignment as Active. Never produces an interview with fewer than two
// active assignments. Callers (the decline endpoint) catch the throw and
// return a 409 so the interviewer sees an error.

const REPLACEMENT_UNAVAILABLE = "No replacement interviewer available";

export async function reassignInterviewer(
  interviewId: string,
  decliningAssignmentId: string,
  by?: { userId: string; request?: Request },
) {
  // Calendars are read up front, outside the transaction (see assignInterviewers).
  const cycle = await prisma.interview.findUnique({
    where: { id: interviewId },
    select: { applicationCycleId: true, interviewRoundId: true },
  });
  const calendars = cycle ? await cycleInterviewerCalendars(cycle.applicationCycleId, cycle.interviewRoundId) : new Map();
  const result = await prisma.$transaction(async (tx) => {
    const assignment = await tx.interviewAssignment.findUnique({
      where: { id: decliningAssignmentId },
      include: {
        interview: {
          include: {
            domainApplication: { include: { domain: { select: { id: true } } } },
          },
        },
        cycleInterviewer: true,
      },
    });
    if (!assignment) throw new Error("Assignment not found");
    if (assignment.interview.id !== interviewId) {
      throw new Error("Assignment does not belong to this interview");
    }

    const { interview } = assignment;
    const config = await tx.interviewConfig.findUnique({
      where: {
        applicationCycleId_interviewRoundId: {
          applicationCycleId: interview.applicationCycleId,
          interviewRoundId: interview.interviewRoundId,
        },
      },
    });
    if (!config) throw new Error("No interview config");

    const { bufferMinutes } = config;
    const role = assignment.role;

    // Applicant's domain — used for the in-domain / cross-domain filter.
    // DomainApplication.domainId is always set (reconcileDomainApplications
    // writes it for every applicant group).
    const applicantDomainId = interview.domainApplication.domain!.id;

    // Exclude any MEMBER (not just their row) who already holds an active
    // assignment on this interview. Without this, a member with multiple
    // CycleInterviewer rows could be "reassigned" onto themselves via a
    // different row.
    const existingAssignments = await tx.interviewAssignment.findMany({
      where: { interviewId: interview.id, status: "Active" },
      include: { cycleInterviewer: { select: { userId: true } } },
    });
    const existingMemberIds = new Set(
      existingAssignments.map((a) => a.cycleInterviewer.userId),
    );

    // Load every CycleInterviewer in the cycle so we can build member-level
    // aggregations (same pattern as assignInterviewers).
    const allInterviewers = await tx.cycleInterviewer.findMany({
      where: { applicationCycleId: interview.applicationCycleId, interviewRoundId: interview.interviewRoundId },
      include: {
        interviewAssignments: {
          where: ACTIVE_ASSIGNMENT_WITH_ACTIVE_INTERVIEW,
          include: { interview: true },
        },
      },
    });
    const { memberIntervals, memberActiveCount } = buildMemberAggregations(
      allInterviewers,
      bufferMinutes,
    );

    const singleDomainPool = isSingleDomainPool(allInterviewers, [applicantDomainId]);
    const candidates = allInterviewers.filter((r) => {
      if (existingMemberIds.has(r.userId)) return false;
      if (role === "InDomain") return r.domainId === applicantDomainId;
      return singleDomainPool || r.domainId !== applicantDomainId;
    });

    const freeAndSorted = candidates
      .filter((r) => {
        const check: InterviewerFreeCheck = {
          cycleInterviewerId: r.id,
          userId: r.userId,
          domainId: r.domainId,
          availability: calendars.get(r.userId)?.available ?? [],
          bookedIntervals: memberIntervals.get(r.userId) ?? [],
        };
        return isInterviewerFree(check, interview.startTime, interview.endTime);
      })
      .sort(
        (a, b) =>
          (memberActiveCount.get(a.userId) ?? 0) -
          (memberActiveCount.get(b.userId) ?? 0),
      );

    if (freeAndSorted.length === 0) {
      // No replacement available. Throw so the outer transaction rolls back
      // — the declining assignment has NOT been updated yet, so rollback
      // leaves it Active exactly as it was.
      throw new Error(REPLACEMENT_UNAVAILABLE);
    }

    // Commit the atomic swap: mark old as Declined, create new Active.
    await tx.interviewAssignment.update({
      where: { id: decliningAssignmentId },
      data: { status: "Declined" },
    });
    const created = await tx.interviewAssignment.create({
      data: {
        interviewId: interview.id,
        cycleInterviewerId: freeAndSorted[0].id,
        role,
        status: "Active",
      },
    });
    await emit(tx as EventTx, {
      type: "hiring.interview.declined",
      entityId: interview.id,
      actor: by ? memberActor(by.userId) : SYSTEM,
      data: {
        cycleId: interview.applicationCycleId,
        domainApplicationId: interview.domainApplicationId,
        declinedAssignmentId: decliningAssignmentId,
        newAssignmentId: created.id,
      },
      request: by?.request,
    });
    return {
      reassigned: true as const,
      newInterviewerId: created.cycleInterviewerId,
      newAssignmentId: created.id,
      oldCycleInterviewerId: assignment.cycleInterviewerId,
      domainApplicationId: interview.domainApplicationId,
    };
  });

  if (result.reassigned) {
    notifyInterviewAssigned({
      assignmentIds: [result.newAssignmentId],
    }).catch(() => {});
    sendReassignmentEmails(
      interviewId,
      result.domainApplicationId,
      result.oldCycleInterviewerId,
      result.newInterviewerId,
    ).catch(() => {});
    // Keep the Meet event's guest list current so the new interviewer is a
    // recognized guest (no knock) and the old one drops off. Best-effort no-op
    // when the interview has no Meet event.
    syncInterviewMeetAttendees(interviewId).catch(() => {});
  }

  return result;
}

export function isNoReplacementError(error: unknown): boolean {
  return error instanceof Error && error.message === REPLACEMENT_UNAVAILABLE;
}

// Release the room an interview was holding, if any — shared by every path
// that cancels or re-books an interview (cancel, reschedule, location
// change). The applicant isn't a User, so the actor for the cancel is the
// booking's own holder (an interviewer), which the caller must have selected.
export async function releaseInterviewRoom(
  interview: { roomBookingId: string | null; roomBooking?: { userId: string } | null },
  tx: Prisma.TransactionClient,
): Promise<void> {
  if (!interview.roomBookingId || !interview.roomBooking) return;
  await cancelRoomBooking(interview.roomBookingId, interview.roomBooking.userId, {}, tx);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function isInterviewerFree(
  interviewer: InterviewerFreeCheck,
  slotStart: Date,
  slotEnd: Date,
): boolean {
  // Must be free on their calendar for the entire slot
  const covered = interviewer.availability.some(
    (a) => a.startTime <= slotStart && a.endTime >= slotEnd,
  );
  if (!covered) return false;

  // Must not have any booked interval overlapping the slot
  const conflict = interviewer.bookedIntervals.some(
    (b) => b.start < slotEnd && b.end > slotStart,
  );
  return !conflict;
}

export function generateCandidateSlots(
  startDate: Date,
  endDate: Date,
  dayStartHour: number,
  dayEndHour: number,
  slotDurationMinutes: number,
  timezone: string,
): Date[] {
  const slots: Date[] = [];
  const first = getZonedYMD(startDate, timezone);
  const last = getZonedYMD(endDate, timezone);
  const lastDay = Date.UTC(last.year, last.month - 1, last.day);
  const now = new Date();

  // Walks calendar dates, not instants: a local midnight stepped by whole UTC
  // days drifts onto the previous date after a clock change.
  for (
    let date = new Date(Date.UTC(first.year, first.month - 1, first.day));
    date.getTime() <= lastDay;
    date = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1))
  ) {
    const dayOfWeek = date.getUTCDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) continue;

    const y = date.getUTCFullYear();
    const mo = date.getUTCMonth() + 1;
    const d = date.getUTCDate();

    for (let hour = dayStartHour; hour < dayEndHour; hour++) {
      for (let minute = 0; minute < 60; minute += 15) {
        const slotStart = zonedWallTimeUtc(y, mo, d, hour, minute, timezone);
        const slotEnd = new Date(slotStart.getTime() + slotDurationMinutes * 60_000);

        const slotEndLocal = getZonedParts(slotEnd, timezone);
        if (slotEndLocal.hour > dayEndHour || (slotEndLocal.hour === dayEndHour && slotEndLocal.minute > 0)) {
          continue;
        }

        if (slotStart > now) {
          slots.push(slotStart);
        }
      }
    }
  }

  return slots;
}

