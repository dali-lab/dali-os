import type { Route } from "./+types/api.core.term-forms.count";
import { needsCoreCountResponse } from "~/core/lib/needs-core-count.server";
import { loadTermFormsNeedsCore } from "~/projects/lib/term-forms-needs-core.server";

export async function loader({ request }: Route.LoaderArgs) {
  return needsCoreCountResponse(request, async () => (await loadTermFormsNeedsCore()).count);
}
