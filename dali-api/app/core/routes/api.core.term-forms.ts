import type { Route } from "./+types/api.core.term-forms";
import { handleTermFormsAction } from "~/projects/lib/term-forms-actions.server";

export async function action({ request }: Route.ActionArgs) {
  return handleTermFormsAction(request);
}
