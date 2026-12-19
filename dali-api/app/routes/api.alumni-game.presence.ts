import type { Route } from "./+types/api.alumni-game.presence";
import { requirePresenceSession } from "~/alumni/lib/presence-access.server";
import { heartbeat, kickFromPod, leave } from "~/alumni/lib/alumni-presence.server";
import { isLabServerId } from "~/components/alumni-game/servers";
import { isAvatarConfig, isHeading } from "~/components/alumni-game/pixel-avatar";
import { INTERACTABLES, WORLD } from "~/components/alumni-game/lab-data";
import { parseEmote } from "~/components/alumni-game/social";

const isPodId = (v: unknown): v is string => INTERACTABLES.some((i) => i.inside && i.id === v);

export async function action({ request }: Route.ActionArgs) {
  const session = await requirePresenceSession(request);
  if (!session.ok) return session.response;
  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }
  const userId = session.auth.user.sub;

  const body = (await request.json().catch(() => null)) as {
    intent?: unknown;
    server?: unknown;
    avatar?: unknown;
    x?: unknown;
    y?: unknown;
    sitting?: unknown;
    pod?: unknown;
    emote?: unknown;
  } | null;

  if (body?.intent === "leave") {
    await leave(userId);
    return Response.json({ ok: true });
  }

  if (body?.intent === "kick") {
    if (!isLabServerId(body.server) || !isPodId(body.pod)) {
      return Response.json({ error: "Invalid kick" }, { status: 400 });
    }
    const { kicked } = await kickFromPod(body.server, userId, body.pod);
    return Response.json({ ok: true, kicked: kicked.length });
  }

  if (
    !body ||
    !isLabServerId(body.server) ||
    !isAvatarConfig(body.avatar) ||
    typeof body.x !== "number" ||
    typeof body.y !== "number" ||
    !Number.isFinite(body.x) ||
    !Number.isFinite(body.y)
  ) {
    return Response.json({ error: "Invalid heartbeat" }, { status: 400 });
  }

  const emote = parseEmote(body.emote);
  const result = await heartbeat(body.server, {
    userId,
    name: session.auth.user.firstName ?? "",
    avatar: body.avatar,
    x: Math.min(Math.max(body.x, 0), WORLD.width),
    y: Math.min(Math.max(body.y, 0), WORLD.height),
    ...(isHeading(body.sitting) ? { sitting: body.sitting } : {}),
    ...(isPodId(body.pod) ? { pod: body.pod } : {}),
    ...(emote ? { emote } : {}),
  });
  if (!result.ok) {
    return Response.json({ error: "full", counts: result.counts }, { status: 409 });
  }
  return Response.json({
    ok: true,
    server: result.server,
    counts: result.counts,
    ...(result.kickedFrom ? { kickedFrom: result.kickedFrom } : {}),
    players: result.players.map((p) => ({
      id: p.userId,
      name: p.name,
      avatar: p.avatar,
      x: p.x,
      y: p.y,
      sitting: p.sitting,
      pod: p.pod,
      emote: p.emote,
    })),
  });
}
