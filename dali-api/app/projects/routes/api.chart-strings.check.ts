import type { Route } from "./+types/api.chart-strings.check";
import { requireLedgerCore } from "~/projects/lib/chart-string-api.server";
import { checkChartStringLedger } from "~/lib/dartmouth-accounts.server";

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLedgerCore(request);
  if (gate instanceof Response) return gate;
  const s = (new URL(request.url).searchParams.get("s") ?? "").trim();
  if (!s || s.length > 80) return Response.json({ check: null });
  return Response.json({ check: await checkChartStringLedger(s) });
}
