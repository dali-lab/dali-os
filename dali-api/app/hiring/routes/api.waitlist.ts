import type { Route } from "./+types/api.waitlist";
import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isAdminOnlyCycle } from "~/hiring/lib/applicant-groups";
import { listActiveWaitlistEntries } from "~/hiring/lib/waitlist.server";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const cycleId = url.searchParams.get("cycleId") ?? undefined;

  const entries = (await listActiveWaitlistEntries({ cycleId })).filter(
    (e) => roles.isAdmin || !isAdminOnlyCycle(e.cycle.applicants),
  );
  return Response.json({ entries });
}
