import type { Route } from "./+types/api.expenses.review-count";
import { countAwaitingReview } from "../lib/expenses.server";
import { guardExpenses } from "./guard.server";

export async function loader({ request }: Route.LoaderArgs) {
  const guard = await guardExpenses(request, { write: false, page: false });
  if (!guard.ok) return guard.response.status === 404 ? Response.json({ count: 0 }) : guard.response;
  if (!guard.viewer.isCore) return Response.json({ count: 0 });
  return Response.json({ count: await countAwaitingReview(guard.viewer) });
}
