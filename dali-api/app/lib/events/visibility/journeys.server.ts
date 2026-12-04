import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import type { EventRow, VisibilityRule } from "../types";

async function onJourney(journeyId: string, userId: string, request: Request, owner: boolean) {
  if (await isCore(userId, request)) return true;
  const row = await prisma.onboardingJourneyCollaborator.findFirst({
    where: { journeyId, userId, ...(owner ? { role: "Owner" } : {}) },
    select: { userId: true },
  });
  return row !== null;
}

const isActor = (event: EventRow, userId: string) => event.actorId !== null && event.actorId === userId;

export const JOURNEYS_VISIBILITY = {
  "journeys-authors": (event, viewer, request) => onJourney(event.entityId, viewer.userId, request, false),
  "journeys-owners": (event, viewer, request) => onJourney(event.entityId, viewer.userId, request, true),
  "journeys-core-or-actor": async (event, viewer, request) =>
    isActor(event, viewer.userId) || (await isCore(viewer.userId, request)),
  "journeys-progress": async (event, viewer, request) =>
    isActor(event, viewer.userId) || (await onJourney(event.entityId, viewer.userId, request, false)),
  "journeys-lab": async (event, viewer, request) => {
    const row = await prisma.onboardingLabSubmission.findUnique({
      where: { id: event.entityId },
      select: { userId: true, journeyId: true },
    });
    if (!row) return false;
    return row.userId === viewer.userId || (await onJourney(row.journeyId, viewer.userId, request, false));
  },
} as const satisfies Record<string, VisibilityRule>;
