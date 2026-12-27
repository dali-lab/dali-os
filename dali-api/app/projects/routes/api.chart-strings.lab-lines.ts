import type { Route } from "./+types/api.chart-strings.lab-lines";
import { requireLedgerCore } from "~/projects/lib/chart-string-api.server";
import { DartmouthUnavailableError, labLines } from "~/lib/dartmouth-accounts.server";

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLedgerCore(request);
  if (gate instanceof Response) return gate;
  try {
    return Response.json({ lines: await labLines() });
  } catch (err) {
    if (err instanceof DartmouthUnavailableError) return Response.json({ lines: [], unavailable: true });
    throw err;
  }
}
