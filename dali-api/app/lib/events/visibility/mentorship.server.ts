import { prisma } from "~/lib/db.server";
import { canViewMentorNote, canViewMentorship } from "~/mentorship/lib/visibility";
import { isCore } from "~/lib/roles";
import type { VisibilityRule } from "../types";

export const MENTORSHIP_VISIBILITY = {
  "mentorship-area": (event, viewer) => canViewMentorship(viewer.userId),
  "mentorship-core": (event, viewer, request) => isCore(viewer.userId, request),
  "mentorship-note": async (event, viewer, request) => {
    const note = await prisma.mentorNote.findUnique({
      where: { id: event.entityId },
      select: { mentorId: true, pageId: true },
    });
    if (note) return canViewMentorNote(viewer.userId, note);
    return event.actorId === viewer.userId || (await isCore(viewer.userId, request));
  },
} as const satisfies Record<string, VisibilityRule>;
