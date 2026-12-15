import type { Route } from "./+types/api.cycles.$cycleId.interview-config";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { hasCycleAccess } from "~/lib/roles";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { withCors, handlePreflight } from "~/lib/cors";
import { idSchema, parseJson } from "~/lib/validate";
import { APPLICATION_TZ, isValidTimezone } from "~/lib/timezone";
import { saveInterviewConfig } from "~/hiring/lib/rubrics.server";
import { applyRoomHolds } from "~/hiring/lib/interview-room-holds.server";
import { FIRST_INTERVIEW_ROUND_ID, findInterviewRound, parseTimeline } from "~/hiring/lib/cycle-timeline";

const ROOMS_INCLUDE = {
  rooms: { where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } },
} as const;

const InterviewConfigSchema = z
  .object({
    slotDurationMinutes: z.number().int().min(5).max(240).optional(),
    bufferMinutes: z.number().int().min(0).max(120).optional(),
    dayStartHour: z.number().int().min(0).max(23).optional(),
    dayEndHour: z.number().int().min(0).max(23).optional(),
    interviewStartDate: z.string().datetime({ offset: true }),
    interviewEndDate: z.string().datetime({ offset: true }),
    timezone: idSchema.optional(),
    rescheduleNoticeHours: z.number().int().min(0).max(168).optional(),
    cancelNoticeHours: z.number().int().min(0).max(168).optional(),
    bookingNoticeHours: z.number().int().min(0).max(168).optional(),
    roomIds: z.array(idSchema).optional(),
    holdRooms: z.boolean().optional(),
    overrideConflicts: z.boolean().optional(),
    interviewRoundId: idSchema.optional(),
  })
  .refine(
    (v) =>
      v.dayStartHour === undefined ||
      v.dayEndHour === undefined ||
      v.dayStartHour < v.dayEndHour,
    { message: "dayStartHour must be less than dayEndHour" },
  )
  .refine(
    (v) => new Date(v.interviewEndDate) >= new Date(v.interviewStartDate),
    { message: "interviewEndDate must be on or after interviewStartDate" },
  );

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  if (!(await hasCycleAccess(auth.user.sub, params.cycleId!)))
    return forbidden(request);

  const round = new URL(request.url).searchParams.get("round") ?? FIRST_INTERVIEW_ROUND_ID;
  const configs = await prisma.interviewConfig.findMany({
    where: { applicationCycleId: params.cycleId },
    orderBy: { createdAt: "asc" },
    include: ROOMS_INCLUDE,
  });
  const own = configs.find((c) => c.interviewRoundId === round);
  // A round with no settings yet starts from the latest round's, unsaved
  // (id null) so the schedule still reads as not set up.
  const latest = configs.at(-1);
  const config = own ?? (latest ? { ...latest, id: null, interviewRoundId: round } : null);

  return withCors(request, Response.json(config));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  const denied = await requireCycleAccess(request, auth.user.sub, params.cycleId!);
  if (denied) return denied;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const body = await parseJson(request, InterviewConfigSchema);
  if (body instanceof Response) return withCors(request, body);

  if (body.timezone !== undefined && !isValidTimezone(body.timezone)) {
    return withCors(request, Response.json({ error: "Invalid timezone" }, { status: 400 }));
  }

  const cycleId = params.cycleId!;
  const interviewRoundId = body.interviewRoundId ?? FIRST_INTERVIEW_ROUND_ID;
  const [cycle, others] = await Promise.all([
    prisma.applicationCycle.findUnique({ where: { id: cycleId }, select: { timeline: true } }),
    prisma.interviewConfig.findMany({
      where: { applicationCycleId: cycleId },
      include: { rooms: { select: { id: true, name: true } } },
    }),
  ]);
  if (!cycle || !findInterviewRound(parseTimeline(cycle.timeline), interviewRoundId)) {
    return withCors(request, Response.json({ error: "That interview round isn't on the timeline." }, { status: 400 }));
  }
  const existing = others.find((c) => c.interviewRoundId === interviewRoundId);

  const effective = {
    interviewStartDate: new Date(body.interviewStartDate),
    interviewEndDate: new Date(body.interviewEndDate),
    dayStartHour: body.dayStartHour ?? existing?.dayStartHour ?? 9,
    dayEndHour: body.dayEndHour ?? existing?.dayEndHour ?? 18,
    timezone: body.timezone ?? existing?.timezone ?? APPLICATION_TZ,
    holdRooms: body.holdRooms ?? existing?.holdRooms ?? false,
  };

  const rooms =
    body.roomIds !== undefined
      ? await prisma.room.findMany({
          where: { id: { in: body.roomIds }, archivedAt: null },
          select: { id: true, name: true },
        })
      : existing?.rooms ?? [];

  const applied = await applyRoomHolds({
    cycleId,
    configs: [
      ...others.filter((c) => c.interviewRoundId !== interviewRoundId),
      { ...effective, rooms },
    ],
    actorUserId: auth.user.sub,
    override: body.overrideConflicts ?? false,
  });

  if (!applied.ok) {
    return withCors(
      request,
      Response.json(
        {
          error: "Some bookings overlap the hold",
          conflicts: applied.conflicts.map((c) => ({
            roomId: c.roomId,
            roomName: c.roomName,
            items: c.items.map((i) => ({
              kind: i.kind,
              id: i.id,
              title: i.title,
              start: i.start.toISOString(),
              end: i.end.toISOString(),
              organizer: { firstName: i.organizer.firstName, lastName: i.organizer.lastName },
              recurring: i.recurring,
            })),
          })),
        },
        { status: 409 },
      ),
    );
  }

  const config = await saveInterviewConfig({
    cycleId,
    interviewRoundId,
    existing: existing ?? null,
    effective,
    rooms,
    actorId: auth.user.sub,
    request,
    update: {
      slotDurationMinutes: body.slotDurationMinutes,
      bufferMinutes: body.bufferMinutes,
      dayStartHour: body.dayStartHour,
      dayEndHour: body.dayEndHour,
      interviewStartDate: effective.interviewStartDate,
      interviewEndDate: effective.interviewEndDate,
      rescheduleNoticeHours: body.rescheduleNoticeHours ?? 12,
      cancelNoticeHours: body.cancelNoticeHours ?? 0,
      bookingNoticeHours: body.bookingNoticeHours ?? 12,
      timezone: body.timezone ?? APPLICATION_TZ,
      holdRooms: effective.holdRooms,
      ...(body.roomIds !== undefined ? { rooms: { set: rooms.map((r) => ({ id: r.id })) } } : {}),
    },
    create: {
      applicationCycleId: cycleId,
      interviewRoundId,
      slotDurationMinutes: body.slotDurationMinutes ?? 30,
      bufferMinutes: body.bufferMinutes ?? 15,
      dayStartHour: body.dayStartHour ?? 9,
      dayEndHour: body.dayEndHour ?? 18,
      interviewStartDate: effective.interviewStartDate,
      interviewEndDate: effective.interviewEndDate,
      rescheduleNoticeHours: body.rescheduleNoticeHours ?? 12,
      cancelNoticeHours: body.cancelNoticeHours ?? 0,
      bookingNoticeHours: body.bookingNoticeHours ?? 12,
      timezone: body.timezone ?? APPLICATION_TZ,
      holdRooms: effective.holdRooms,
      ...(body.roomIds !== undefined ? { rooms: { connect: rooms.map((r) => ({ id: r.id })) } } : {}),
    },
  });

  return withCors(request, Response.json(config));
}
