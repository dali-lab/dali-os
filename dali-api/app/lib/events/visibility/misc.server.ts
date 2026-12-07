import { prisma } from "~/lib/db.server";
import { getUserRoles } from "~/lib/roles";
import { listVisibleGroupIdsForUser } from "~/lib/groups.server";
import { canViewReleaseNote } from "~/lib/release-notes";
import type { VisibilityRule } from "../types";
import { galleryViewerRoles } from "./gallery.server";

export const MISC_VISIBILITY = {
  "misc-lab": async (_event, viewer, request) => (await galleryViewerRoles(viewer.userId, request)).lab,
  "misc-release-note": async (event, viewer, request) => {
    const roles = await getUserRoles(viewer.userId, request);
    if (roles.isCore) return true;
    if (!roles.isLabMemberOrAlum) return false;
    const note = await prisma.releaseNote.findUnique({
      where: { id: event.entityId },
      select: { status: true, allMembers: true, groupIds: true },
    });
    if (!note || note.status !== "Published") return false;
    const groups = await listVisibleGroupIdsForUser(viewer.userId, request);
    return canViewReleaseNote(note, { isCore: false, groupIds: groups.map((g) => g.id) });
  },
} as const satisfies Record<string, VisibilityRule>;
