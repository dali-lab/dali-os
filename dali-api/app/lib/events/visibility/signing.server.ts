import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { isInMemberAudience } from "~/signing/lib/state.server";
import type { VisibilityRule } from "../types";

export const SIGNING_VISIBILITY = {
  "signing-core": (_event, viewer, request) => isCore(viewer.userId, request),
  "signing-signer": async (event, viewer, request) =>
    event.actorId === viewer.userId || (await isCore(viewer.userId, request)),
  "signing-binding": async (event, viewer, request) => {
    if (await isCore(viewer.userId, request)) return true;
    const binding = await prisma.signingBinding.findUnique({
      where: { id: event.entityId },
      select: { termId: true, document: { select: { audience: true, audienceGroupId: true } } },
    });
    return !!binding && isInMemberAudience(viewer.userId, binding);
  },
} as const satisfies Record<string, VisibilityRule>;
