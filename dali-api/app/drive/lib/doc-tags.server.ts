import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type Common = { actorId: string; request?: Request; via?: "mcp" };

const viaMeta = (via?: "mcp") => (via ? { via } : {});

export function slugifyTag(label: string): string {
  return (
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "tag"
  );
}

const TAG_SELECT = { id: true, label: true, slug: true, color: true } as const;
type TagRow = { id: string; label: string; slug: string; color: string | null };

export async function createDocTag(
  args: Common & { label: string; color?: string | null },
  tx?: EventTx,
): Promise<{ ok: true; tag: TagRow; revived: boolean } | { ok: false; reason: "exists" }> {
  const slug = slugifyTag(args.label);
  const existing = await prisma.docTag.findUnique({ where: { slug } });
  if (existing && !existing.archivedAt) return { ok: false, reason: "exists" };
  return withEventsTx(tx, async (db) => {
    const tag = existing
      ? await db.docTag.update({
          where: { id: existing.id },
          data: { archivedAt: null, label: args.label, color: args.color ?? existing.color },
          select: TAG_SELECT,
        })
      : await db.docTag.create({
          data: { label: args.label, slug, color: args.color ?? null },
          select: TAG_SELECT,
        });
    await emit(db, {
      type: "doc_tag.created",
      entityId: tag.id,
      actor: memberActor(args.actorId),
      data: { revived: existing !== null },
      request: args.request,
      auditMetadata: { label: tag.label, slug: tag.slug, ...viaMeta(args.via) },
    });
    return { ok: true as const, tag, revived: existing !== null };
  });
}

export async function archiveDocTag(args: Common & { tagId: string }, tx?: EventTx): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.docTag.update({ where: { id: args.tagId }, data: { archivedAt: new Date() } });
    await emit(db, {
      type: "doc_tag.archived",
      entityId: args.tagId,
      actor: memberActor(args.actorId),
      data: {},
      request: args.request,
    });
  });
}

export type TagTarget = "doc" | "file";

export async function setDocTag(
  args: Common & { targetType: TagTarget; targetId: string; tagId: string; op: "add" | "remove" },
  tx?: EventTx,
): Promise<boolean> {
  const { targetType, targetId, tagId, op } = args;
  const actor = memberActor(args.actorId);
  const existing =
    targetType === "doc"
      ? await prisma.pageTag.findUnique({ where: { pageId_tagId: { pageId: targetId, tagId } }, select: { tagId: true } })
      : await prisma.projectFileTag.findUnique({
          where: { fileId_tagId: { fileId: targetId, tagId } },
          select: { tagId: true },
        });
  if ((op === "add") === (existing !== null)) return false;

  await withEventsTx(tx, async (db) => {
    if (targetType === "doc") {
      if (op === "add") await db.pageTag.create({ data: { pageId: targetId, tagId } });
      else await db.pageTag.deleteMany({ where: { pageId: targetId, tagId } });
      if (op === "add") {
        await emit(db, { type: "document.tagged", entityId: targetId, actor, data: { tagId }, request: args.request });
      } else {
        await emit(db, { type: "document.untagged", entityId: targetId, actor, data: { tagId }, request: args.request });
      }
      return;
    }
    if (op === "add") await db.projectFileTag.create({ data: { fileId: targetId, tagId } });
    else await db.projectFileTag.deleteMany({ where: { fileId: targetId, tagId } });
    if (op === "add") {
      await emit(db, { type: "file.tagged", entityId: targetId, actor, data: { tagId }, request: args.request });
    } else {
      await emit(db, { type: "file.untagged", entityId: targetId, actor, data: { tagId }, request: args.request });
    }
  });
  return true;
}
