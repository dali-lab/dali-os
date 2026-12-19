import type { Route } from "./+types/api.alumni-game.quest";
import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isChoiceFieldKey, isQuestFieldKey } from "~/alumni/lib/quest";
import { chooseQuest, confirmQuestEmail } from "~/alumni/lib/quest-choose.server";
import { acceptQuest, answerQuest, importQuestJobs, skipQuest } from "~/alumni/lib/quest-chat.server";

export async function action({ request }: Route.ActionArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  const userId = session.auth.user.sub;

  const body = (await request.json().catch(() => null)) as {
    intent?: unknown;
    field?: unknown;
    value?: unknown;
    address?: unknown;
    code?: unknown;
    history?: unknown;
    jobs?: unknown;
  } | null;

  if (body?.intent === "accept") {
    const accepted = await acceptQuest(userId);
    if (!accepted) return Response.json({ error: "Create your avatar first" }, { status: 400 });
    return Response.json({ ok: true, ...accepted });
  }

  if (body?.intent === "answer") {
    if (!isQuestFieldKey(body.field) || typeof body.value !== "string") {
      return Response.json({ error: "Invalid answer" }, { status: 400 });
    }
    const result = await answerQuest({
      request,
      userId,
      firstName: session.auth.user.firstName ?? "",
      field: body.field,
      value: body.value,
      history: body.history,
    });
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
    const { ok, profile, percent, say, savedField, awaitingCode, rolesRound } = result;
    return Response.json({ ok, profile, percent, say, savedField, awaitingCode, rolesRound });
  }

  if (body?.intent === "choose") {
    if (!isChoiceFieldKey(body.field)) return Response.json({ error: "Invalid choice" }, { status: 400 });
    const result = await chooseQuest({ request, userId, field: body.field, value: body.value });
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
    return Response.json(result);
  }

  if (body?.intent === "confirm-email") {
    if (!(await getUserRoles(userId, request)).hasAlumniView) {
      return Response.json({ error: "Tim only asks alumni about that." }, { status: 403 });
    }
    const result = await confirmQuestEmail({ request, userId, address: body.address, code: body.code });
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
    return Response.json(result);
  }

  if (body?.intent === "import-jobs") {
    if (!(await getUserRoles(userId, request)).hasAlumniView) {
      return Response.json({ error: "Tim only asks alumni about that." }, { status: 403 });
    }
    const result = await importQuestJobs(userId, body.jobs);
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
    return Response.json(result);
  }

  if (body?.intent === "skip") {
    if (!isQuestFieldKey(body.field)) return Response.json({ error: "Invalid skip" }, { status: 400 });
    const result = await skipQuest(userId, body.field);
    if (!result.ok) return Response.json({ error: result.error }, { status: 400 });
    const { ok, profile, percent, say } = result;
    return Response.json({ ok, profile, percent, say });
  }

  return Response.json({ error: "Unknown intent" }, { status: 400 });
}
