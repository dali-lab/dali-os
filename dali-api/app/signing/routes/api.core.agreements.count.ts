import type { Route } from "./+types/api.core.agreements.count";
import { needsCoreCountResponse } from "~/core/lib/needs-core-count.server";
import { loadAgreementsNeedsCore } from "~/signing/lib/needs-core.server";

export async function loader({ request }: Route.LoaderArgs) {
  return needsCoreCountResponse(request, async () => (await loadAgreementsNeedsCore()).count);
}
