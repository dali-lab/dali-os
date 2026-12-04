import { prisma } from "~/lib/db.server";
import { getUserRoles, isCore, isLabMemberOrAlum } from "~/lib/roles";
import type { VisibilityRule } from "../types";
import { keyedBy } from "../visibility-keys";

export const COMMUNITY_VISIBILITY = {
  "community-lab": (_event, viewer, request) => isLabMemberOrAlum(viewer.userId, request),
  "community-opportunity-response": async (event, viewer, request) => {
    if (event.actorId === viewer.userId || (await isCore(viewer.userId, request))) return true;
    const response = await prisma.opportunityResponse.findUnique({
      where: { id: event.entityId },
      select: { post: { select: { authorId: true } } },
    });
    return response?.post.authorId === viewer.userId;
  },
  "community-event": async (event, viewer, request) => {
    if (!(await isLabMemberOrAlum(viewer.userId, request))) return false;
    const found = await prisma.communityEvent.findUnique({
      where: { id: event.entityId },
      select: { audience: true, hostId: true },
    });
    if (!found) return false;
    if (found.audience !== "alumni" || found.hostId === viewer.userId) return true;
    return (await getUserRoles(viewer.userId, request)).isAlumni || (await isCore(viewer.userId, request));
  },
  "community-event-organizer": async (event, viewer, request) => {
    if (event.actorId === viewer.userId || (await isCore(viewer.userId, request))) return true;
    const found = await prisma.communityEvent.findUnique({ where: { id: event.entityId }, select: { hostId: true } });
    return found?.hostId === viewer.userId;
  },
  "community-coffee-chat-responded": keyedBy(["accepted"], async (event, viewer) => {
    if (event.actorId === viewer.userId) return true;
    const accepted = (event.data as { accepted?: boolean } | null)?.accepted === true;
    if (!accepted) return false;
    const invite = await prisma.coffeeChatInvite.findUnique({
      where: { id: event.entityId },
      select: { senderId: true },
    });
    return invite?.senderId === viewer.userId;
  }),
} as const satisfies Record<string, VisibilityRule>;
