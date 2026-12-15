import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { BadRequestError } from "~/lib/http-error";
import { isProjectImageValueAllowed } from "./project-image-keys";

function mediaSources(media: unknown): string[] {
  if (!Array.isArray(media)) return [];
  return media.map((m) => (m as { src?: unknown } | null)?.src).filter((src): src is string => typeof src === "string");
}

export async function saveProjectShowcase(
  args: {
    projectId: string;
    actorId: string;
    data: Record<string, unknown>;
    request?: Request;
    via?: string;
  },
  tx?: EventTx,
) {
  const { projectId, actorId, data } = args;
  const existing = await prisma.projectShowcase.findUnique({
    where: { projectId },
    select: { status: true, heroImageUrl: true, media: true, project: { select: { imageUrl: true } } },
  });
  const incoming = [...(typeof data.heroImageUrl === "string" ? [data.heroImageUrl] : []), ...mediaSources(data.media)];
  if (incoming.some((v) => v.startsWith("uploads/"))) {
    const cover =
      existing?.project?.imageUrl ??
      (await prisma.project.findUnique({ where: { id: projectId }, select: { imageUrl: true } }))?.imageUrl;
    const stored = [cover, existing?.heroImageUrl, ...mediaSources(existing?.media)];
    if (incoming.some((v) => !isProjectImageValueAllowed(v, projectId, stored))) {
      throw new BadRequestError("That image wasn't uploaded for this project. Upload it again.");
    }
  }
  const fields = Object.keys(data).filter((k) => k !== "status");
  const nextStatus = typeof data.status === "string" ? data.status : null;
  const actor = memberActor(actorId);

  return withEventsTx(tx, async (db) => {
    const row = await db.projectShowcase.upsert({
      where: { projectId },
      create: { projectId, updatedById: actorId, ...data },
      update: { updatedById: actorId, ...data },
      select: { status: true },
    });
    if (fields.length > 0) {
      await emit(db, { type: "project.showcase.updated", entityId: projectId, actor, data: { fields }, request: args.request });
    }
    const from = existing?.status ?? "NotStarted";
    if (nextStatus !== null && nextStatus !== from) {
      await emit(db, {
        type: "project.showcase.status.changed",
        entityId: projectId,
        actor,
        data: { from, to: nextStatus },
        auditMetadata: { projectId, status: nextStatus, ...(args.via ? { via: args.via } : {}) },
        request: args.request,
      });
    }
    return row;
  });
}
