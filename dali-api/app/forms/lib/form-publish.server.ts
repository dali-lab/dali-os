import { prisma } from "~/lib/db.server";
import { invalidateLayoutCache } from "~/lib/layout-cache.server";
import {
  afterCommit,
  emit,
  emitMany,
  MAX_EMIT_MANY,
  SYSTEM,
  withEventsTx,
  type ActorInput,
  type EventTx,
} from "~/lib/events/emit.server";

// Unguessable public token for a published form's external fill URL.
export function newPublicToken(): string {
  // 24 bytes of URL-safe randomness — collision-resistant, not enumerable.
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isFormOpen(
  form: { published: boolean; closesAt: Date | null },
  now = new Date(),
): boolean {
  return form.published && (!form.closesAt || form.closesAt > now);
}

// Publishing mints the link token on first publish and reuses it after, so a
// shared link stays valid; unpublishing keeps the token so a re-publish
// restores the same link. A managed form's feature passes clearWindow: the
// builder hides the schedule for managed forms, so a window set before the
// form was bound would otherwise flip it later with no way to see why.
export async function setFormPublished(
  formId: string,
  published: boolean,
  opts: {
    actor?: ActorInput;
    request?: Request;
    tx?: EventTx;
    clearWindow?: boolean;
    window?: { opensAt?: Date | null; closesAt?: Date | null };
  } = {},
  tx?: EventTx,
): Promise<{ ok: true } | { error: string; status: number }> {
  const form = await prisma.form.findUnique({
    where: { id: formId },
    select: { published: true, publicToken: true, closesAt: true, _count: { select: { versions: true } } },
  });
  if (!form) return { error: "Not found", status: 404 };
  if (published && form._count.versions === 0)
    return {
      error: "Add at least one question version before publishing.",
      status: 400,
    };
  const actor = opts.actor ?? SYSTEM;
  await withEventsTx(opts.tx, async (db) => {
    await db.form.update({
      where: { id: formId },
      data: {
        published,
        ...(published ? { publicToken: form.publicToken ?? newPublicToken() } : {}),
        ...(opts.clearWindow ? { opensAt: null, closesAt: null } : {}),
        ...(opts.window?.opensAt !== undefined ? { opensAt: opts.window.opensAt } : {}),
        ...(opts.window?.closesAt !== undefined ? { closesAt: opts.window.closesAt } : {}),
        ...(published &&
        !opts.clearWindow &&
        opts.window?.closesAt === undefined &&
        form.closesAt &&
        form.closesAt <= new Date()
          ? { closesAt: null }
          : {}),
      },
    });
    if (form.published !== published) await recordFormPublishState(db, formId, published, actor, opts.request);
  });
  return { ok: true };
}

export async function recordFormPublishState(
  db: EventTx,
  formId: string,
  published: boolean,
  actor: ActorInput,
  request?: Request,
): Promise<void> {
  if (published) {
    afterCommit(() => invalidateLayoutCache("gates"));
    await emit(db, { type: "form.published", entityId: formId, actor, data: {}, request });
  } else {
    await emit(db, { type: "form.unpublished", entityId: formId, actor, data: {}, request });
  }
}

export async function openFormFromWindow(formId: string, publicToken: string | null, tx?: EventTx): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.form.update({
      where: { id: formId },
      data: { published: true, publicToken: publicToken ?? newPublicToken() },
    });
    await recordFormPublishState(db, formId, true, SYSTEM);
  });
}

export async function closeFormsFromWindow(formIds: string[], tx?: EventTx): Promise<number> {
  let closedCount = 0;
  for (let i = 0; i < formIds.length; i += MAX_EMIT_MANY) {
    const chunk = formIds.slice(i, i + MAX_EMIT_MANY);
    closedCount += await withEventsTx(tx, async (db) => {
      const closed = await db.form.updateManyAndReturn({
        where: { id: { in: chunk }, published: true },
        data: { published: false },
        select: { id: true },
      });
      await emitMany(
        db,
        closed.map((f) => ({ type: "form.unpublished" as const, entityId: f.id, actor: SYSTEM, data: {} })),
      );
      return closed.length;
    });
  }
  return closedCount;
}
