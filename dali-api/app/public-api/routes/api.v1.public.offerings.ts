import type { Route } from "./+types/api.v1.public.offerings";
import { requirePublicKey } from "../lib/public-auth.server";
import {
  listPublicOfferings,
  parseOfferingsFilter,
} from "../lib/public-offerings.server";

// GET /api/v1/public/offerings — Published education offerings for the site's
// offerings section and calendar. Query params:
//   ?scope=upcoming|past|all   which slice (default upcoming)
//   ?from=<ISO>&to=<ISO>       calendar window (overlap); overrides scope
//   ?term=26F                  limit to one term (defaults scope to "all")
//   ?type=miniseries|fellowship|workshop  limit to one offering type

export async function loader({ request }: Route.LoaderArgs) {
  const denied = await requirePublicKey(request);
  if (denied) return denied;

  const parsed = parseOfferingsFilter(new URL(request.url).searchParams);
  if ("error" in parsed) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const offerings = await listPublicOfferings(parsed.filter);
  return Response.json({ offerings, total: offerings.length });
}
