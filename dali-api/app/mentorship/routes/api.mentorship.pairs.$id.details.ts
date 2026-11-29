import type { Route } from "./+types/api.mentorship.pairs.$id.details";
import { requireAuth } from "~/lib/auth";
import { isValidTimezone } from "~/lib/timezone";
import { isValidOneOnOne } from "../lib/one-on-one";
import {
  addGoal,
  deleteGoal,
  ensureSharedNotepad,
  pairForParticipant,
  setGoalDone,
  setOneOnOne,
} from "../lib/pair-details.server";

const MAX_GOAL = 200;

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

// POST /api/mentorship/pairs/:id/details — the mentor and mentee's shared
// goals, weekly 1:1 time and notepad. Only the two people in the pairing.
//   { intent: "add-goal", text }
//   { intent: "set-goal-done", goalId, done }
//   { intent: "delete-goal", goalId }
//   { intent: "set-one-on-one", weekday, minute, timeZone } (mentor only; nulls clear it)
//   { intent: "ensure-notepad" } → { pageId }
export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const me = auth.user.sub;
  const pair = await pairForParticipant(params.id!, me);
  if (!pair) return json({ error: "Forbidden" }, 403);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const intent = body?.intent;

  if (intent === "add-goal") {
    const text = typeof body!.text === "string" ? body!.text.trim() : "";
    if (!text) return json({ error: "Write a goal first." }, 400);
    if (text.length > MAX_GOAL) return json({ error: `Keep goals under ${MAX_GOAL} characters.` }, 400);
    return json(await addGoal(pair, text, me));
  }

  if (intent === "set-goal-done" || intent === "delete-goal") {
    const goalId = typeof body!.goalId === "string" ? body!.goalId : "";
    const ok =
      intent === "delete-goal"
        ? await deleteGoal(pair, goalId)
        : await setGoalDone(pair, goalId, body!.done === true);
    return ok ? json({ ok: true }) : json({ error: "Not found" }, 404);
  }

  if (intent === "set-one-on-one") {
    if (pair.mentorId !== me) return json({ error: "Only the mentor sets the 1:1 time." }, 403);
    if (body!.weekday == null) {
      await setOneOnOne(pair, null);
      return json({ ok: true });
    }
    const slot = { weekday: Number(body!.weekday), minute: Number(body!.minute), timeZone: String(body!.timeZone ?? "") };
    if (!isValidOneOnOne(slot) || !isValidTimezone(slot.timeZone)) return json({ error: "Pick a day and time." }, 400);
    await setOneOnOne(pair, slot);
    return json({ ok: true });
  }

  if (intent === "ensure-notepad") {
    return json(await ensureSharedNotepad(pair, me));
  }

  return json({ error: "Unknown intent" }, 400);
}
