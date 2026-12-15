import { prisma } from "~/lib/db.server";
import { authorizeCollabDoc } from "~/lib/collabAuth.server";
import type { VisibilityRule } from "../types";

export const COLLAB_VISIBILITY = {
  "collab-version-view": async (event, viewer) => {
    const version = await prisma.collabDocumentVersion.findUnique({
      where: { id: event.entityId },
      select: { name: true },
    });
    return !!version && (await authorizeCollabDoc(viewer.userId, version.name)).allowed;
  },
} as const satisfies Record<string, VisibilityRule>;
