import type { Route } from "./+types/api.drive.scope";
import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { buildDriveScopeArgs } from "~/drive/lib/drive-scope-args.server";
import { loadDriveScopeContents } from "~/drive/lib/drive-scopes.server";
import { loadItemTagIds } from "~/drive/lib/drive-hub.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";

const MAX_SCOPES = 12;

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const scopeIds = (new URL(request.url).searchParams.get("scope") ?? "").split(",").filter(Boolean).slice(0, MAX_SCOPES);
  if (scopeIds.length === 0) return Response.json({ error: "Missing scope" }, { status: 400 });

  const [roles, termFilter] = await Promise.all([getUserRoles(gate.auth.user.sub, request), resolveTermFilter(request)]);
  const args = await buildDriveScopeArgs({
    auth: gate.auth,
    isCore: roles.isCore,
    termId: termFilter.isAll ? null : termFilter.termId,
    request,
    withOwners: await isFeatureEnabled("drive-spaces", gate.auth.user.sub, roles, request),
  });
  const scopes = await loadDriveScopeContents(args, scopeIds);
  if (scopes.length === 0) return Response.json({ error: "Drive not found" }, { status: 404 });
  return Response.json({ scopes, itemTagIds: await loadItemTagIds(scopes) });
}
