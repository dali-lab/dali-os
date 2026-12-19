import type { Route } from "./+types/api.chart-strings.grants";
import { requireLedgerCore } from "~/projects/lib/chart-string-api.server";
import { daliGrants, DartmouthUnavailableError, searchGrants } from "~/lib/dartmouth-accounts.server";

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLedgerCore(request);
  if (gate instanceof Response) return gate;
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
  try {
    const grants = q ? await searchGrants(q) : await daliGrants();
    return Response.json({ grants, scope: q ? "search" : "dali" });
  } catch (err) {
    if (err instanceof DartmouthUnavailableError) return Response.json({ grants: [], unavailable: true });
    throw err;
  }
}
