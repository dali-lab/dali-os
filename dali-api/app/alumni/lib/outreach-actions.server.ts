import { fullName } from "~/lib/display";
import { prisma } from "~/lib/db.server";
import { TaskCreateError } from "~/projects/lib/task-create.server";
import {
  InitiativeError,
  addAlumsToRole,
  parseInitiativeInput,
  saveInitiative,
} from "./outreach-initiatives.server";
import { OutreachEmailError, prepareOutreachEmail, sendOutreachEmail } from "./outreach-email.server";
import { loadAlumHistory } from "./outreach-history.server";

export type OutreachActionResult = { status: number; body: Record<string, unknown> };

const fail = (status: number, error: string): OutreachActionResult => ({ status, body: { error } });

function strings(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  return raw.every((v) => typeof v === "string" && v) ? [...new Set(raw as string[])] : null;
}

export async function handleOutreachAction(
  input: unknown,
  actor: { userId: string },
  request?: Request,
): Promise<OutreachActionResult> {
  if (!input || typeof input !== "object") return fail(400, "Invalid request");
  const body = input as Record<string, unknown>;
  try {
    switch (body.intent) {
      case "saveInitiative":
        return { status: 200, body: await saveInitiative(parseInitiativeInput(body.initiative)) };
      case "addAlums": {
        const alumIds = strings(body.alumIds);
        if (!alumIds || typeof body.storyId !== "string" || !body.storyId) return fail(400, "Choose an alum and a role");
        return {
          status: 200,
          body: await addAlumsToRole({
            alumIds,
            storyId: body.storyId,
            actorId: actor.userId,
            ownerId: typeof body.ownerId === "string" && body.ownerId ? body.ownerId : undefined,
            request,
          }),
        };
      }
      case "history": {
        if (typeof body.taskId !== "string") return fail(400, "Missing card");
        const history = await loadAlumHistory(body.taskId);
        return history ? { status: 200, body: history } : fail(404, "Card not found");
      }
      case "emailDraft": {
        if (typeof body.taskId !== "string") return fail(400, "Missing card");
        const sender = await prisma.user.findUnique({ where: { id: actor.userId }, select: { firstName: true, lastName: true } });
        return {
          status: 200,
          body: await prepareOutreachEmail(body.taskId, sender ? fullName(sender) : "", { raw: body.raw === true }),
        };
      }
      case "emailSend": {
        const taskIds = strings(body.taskIds);
        const composeId = typeof body.composeId === "string" ? body.composeId : "";
        if (!taskIds || taskIds.length > 200) return fail(400, "Choose at least one card");
        const results: { taskId: string; ok: boolean; error?: string }[] = [];
        for (const taskId of taskIds) {
          try {
            await sendOutreachEmail({
              taskId,
              actorId: actor.userId,
              composeId,
              subject: String(body.subject ?? ""),
              body: String(body.body ?? ""),
            });
            results.push({ taskId, ok: true });
          } catch (err) {
            if (!(err instanceof OutreachEmailError)) throw err;
            results.push({ taskId, ok: false, error: err.message });
          }
        }
        const failed = results.filter((r) => !r.ok).length;
        return { status: 200, body: { results, sent: results.length - failed, failed } };
      }
      default:
        return fail(400, "Unknown action");
    }
  } catch (err) {
    if (err instanceof InitiativeError || err instanceof OutreachEmailError || err instanceof TaskCreateError) {
      return fail(err.status, err.message);
    }
    throw err;
  }
}
