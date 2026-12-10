import type { Route } from "./+types/api.scheduled-meetings.$id.end-series";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { endSeries, previewEndSeries, snoozeEndNotice } from "~/calendar/lib/end-series.server";

const CHOICES = ["term", "today", "date"] as const;

async function member(request: Request) {
  const auth = await requireAuth(request);
  if (!auth.ok) return { response: withCors(request, auth.response) };
  if (!(await isLabMemberSession(auth, request))) return { response: forbidden(request) };
  return { userId: auth.user.sub };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const who = await member(request);
  if (!who.userId) return who.response;
  const date = new URL(request.url).searchParams.get("date");
  const result = await previewEndSeries(params.id!, who.userId, { date });
  if (!result.ok) return withCors(request, Response.json({ error: result.error }, { status: result.status }));
  return withCors(request, Response.json(result.preview));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const who = await member(request);
  if (!who.userId) return who.response;
  const body = (await request.json().catch(() => null)) as {
    snooze?: boolean;
    choice?: string;
    date?: string;
  } | null;

  if (body?.snooze) {
    const result = await snoozeEndNotice(params.id!, who.userId);
    if (!result.ok) return withCors(request, Response.json({ error: result.error }, { status: result.status }));
    return withCors(request, Response.json({ ok: true }));
  }

  const choice = CHOICES.find((c) => c === body?.choice);
  if (!choice) return withCors(request, Response.json({ error: "Pick when the series ends" }, { status: 400 }));
  const result = await endSeries(params.id!, who.userId, { choice, date: body?.date });
  if (!result.ok) return withCors(request, Response.json({ error: result.error }, { status: result.status }));
  return withCors(request, Response.json({ ok: true }));
}
