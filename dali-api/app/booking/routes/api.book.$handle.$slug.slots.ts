import type { Route } from "./+types/api.book.$handle.$slug.slots";
import { handlePreflight } from "~/lib/cors";
import { checkRateLimit } from "~/lib/rate-limit";
import { withCors } from "~/lib/cors";
import { loadSlots, type SlotLinkRow } from "~/booking/lib/slots.server";
import { slotsQuerySchema } from "~/booking/lib/schemas";
import { clientIp, replyError, reply, resolveGuestLink } from "~/booking/lib/route-helpers.server";
import { MAX_RANGE_DAYS, type SlotsResponse } from "~/booking/lib/types";

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const limited = checkRateLimit(request, { max: 120, windowMs: 60_000 }, `booking-slots:${clientIp(request)}`);
  if (limited) return withCors(request, limited);
  const resolved = await resolveGuestLink(request, params.handle!, params.slug!);
  if (!resolved.ok) return resolved.response;
  const { link } = resolved;

  const parsed = slotsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return replyError(request, "invalid");
  const from = new Date(parsed.data.from);
  const to = new Date(parsed.data.to);
  const durationMin = parsed.data.durationMin ?? link.durations[0];
  if (
    !(to.getTime() > from.getTime()) ||
    to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000 ||
    !link.durations.includes(durationMin)
  ) {
    return replyError(request, "invalid");
  }
  const result = await loadSlots(link as unknown as SlotLinkRow, { durationMin, rangeStart: from, rangeEnd: to });
  const hasOpen = result.slots.some((s) => !s.full);
  return reply(request, { ...result, reason: hasOpen ? null : "no_times" } satisfies SlotsResponse);
}
