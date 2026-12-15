import type { Prisma } from "~/generated/prisma/client";
import { emit, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export async function createFormSubmission(
  tx: EventTx | undefined,
  args: { data: Prisma.FormSubmissionUncheckedCreateInput; select?: { id: true } },
  request?: Request,
): Promise<{ id: string }> {
  const { data } = args;
  const actorId = data.enteredById ?? data.userId ?? null;
  return withEventsTx(tx, async (db) => {
    const created = await db.formSubmission.create({ data, select: { id: true } });
    await emit(db, {
      type: "form.response_submitted",
      entityId: data.formId,
      actor: actorId ? memberActor(actorId) : SYSTEM,
      data: { submissionId: created.id, submitterId: data.userId ?? null, enteredById: data.enteredById ?? null },
      request,
    });
    return created;
  });
}
