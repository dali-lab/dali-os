import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";

export async function createRubric(args: {
  name: string;
  folderPageId: string;
  actorId: string;
  request?: Request;
}): Promise<{ id: string }> {
  return withEvents(async (tx) => {
    const rubric = await tx.rubric.create({
      data: { name: args.name, folderPageId: args.folderPageId },
      select: { id: true },
    });
    await emit(tx, {
      type: "hiring.rubric.created",
      entityId: rubric.id,
      actor: memberActor(args.actorId),
      data: { folderPageId: args.folderPageId },
      request: args.request,
    });
    return rubric;
  });
}

export async function renameRubric(args: { rubricId: string; name: string; actorId: string; request?: Request }): Promise<boolean> {
  return withEvents(async (tx) => {
    const before = await tx.rubric.findUnique({ where: { id: args.rubricId }, select: { name: true } });
    if (!before) return false;
    if (before.name === args.name) return true;
    await tx.rubric.update({ where: { id: args.rubricId }, data: { name: args.name } });
    await emit(tx, {
      type: "hiring.rubric.renamed",
      entityId: args.rubricId,
      actor: memberActor(args.actorId),
      data: {},
      auditMetadata: { name: args.name, before: before.name },
      request: args.request,
    });
    return true;
  });
}

export async function createRubricVersion(args: {
  rubricId: string;
  criteria: Prisma.InputJsonValue;
  actorId: string;
  request?: Request;
}) {
  return withEvents(async (tx) => {
    const last = await tx.rubricVersion.findFirst({
      where: { rubricId: args.rubricId },
      orderBy: { versionNumber: "desc" },
    });
    const versionNumber = (last?.versionNumber ?? 0) + 1;
    const created = await tx.rubricVersion.create({
      data: { rubricId: args.rubricId, versionNumber, criteria: args.criteria, createdById: args.actorId },
    });
    await emit(tx, {
      type: "hiring.rubric.version_created",
      entityId: created.id,
      actor: memberActor(args.actorId),
      data: { rubricId: args.rubricId, versionNumber },
      auditMetadata: { criteriaCount: Array.isArray(args.criteria) ? args.criteria.length : 0 },
      request: args.request,
    });
    return created;
  });
}

export async function saveInterviewConfig(args: {
  cycleId: string;
  interviewRoundId: string;
  existing: { interviewStartDate: Date; interviewEndDate: Date; slotDurationMinutes: number } | null;
  effective: { interviewStartDate: Date; interviewEndDate: Date; holdRooms: boolean };
  rooms: Array<{ id: string }>;
  update: Prisma.InterviewConfigUncheckedUpdateInput;
  create: Prisma.InterviewConfigUncheckedCreateInput;
  actorId: string;
  request?: Request;
}) {
  return withEvents(async (tx) => {
    const config = await tx.interviewConfig.upsert({
      where: {
        applicationCycleId_interviewRoundId: { applicationCycleId: args.cycleId, interviewRoundId: args.interviewRoundId },
      },
      update: args.update,
      create: args.create,
    });
    await emit(tx, {
      type: "hiring.cycle.interview_config.updated",
      entityId: config.id,
      actor: memberActor(args.actorId),
      data: { cycleId: args.cycleId, interviewRoundId: args.interviewRoundId, created: !args.existing },
      auditMetadata: {
        before: args.existing
          ? {
              start: args.existing.interviewStartDate.toISOString(),
              end: args.existing.interviewEndDate.toISOString(),
              slotDurationMinutes: args.existing.slotDurationMinutes,
            }
          : null,
        after: {
          start: args.effective.interviewStartDate.toISOString(),
          end: args.effective.interviewEndDate.toISOString(),
          slotDurationMinutes: config.slotDurationMinutes,
        },
        holdRooms: args.effective.holdRooms,
        roomIds: args.rooms.map((r) => r.id),
      },
      request: args.request,
    });
    return config;
  });
}
