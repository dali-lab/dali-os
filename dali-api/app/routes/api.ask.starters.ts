import type { Route } from "./+types/api.ask.starters";
import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { buildStarterIndex } from "~/ask/starters.server";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const userId = auth.user.sub;
  const roles = await getUserRoles(userId, request);
  if (!roles.isLabMemberOrAlum || !(await isFeatureEnabled("ask-dali", userId, roles, request))) {
    return Response.json({ error: "Not available" }, { status: 403 });
  }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
  return Response.json(await buildStarterIndex({ userId, roles, request }, user?.createdAt ?? null), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
