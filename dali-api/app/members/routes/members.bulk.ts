import type { Route } from "./+types/members.bulk";
import { requireAuth, isLabMemberSession, forbidden } from "~/lib/auth";
import { isCore, isCurrentMember } from "~/lib/roles";
import { canGrantRoles } from "~/admin/lib/role-grants.server";
import {
  BulkActionError,
  addDomainLeadToMembers,
  addMembersToGroup,
  grantCoreTitleToMembers,
  messageMembers,
  parseMemberIds,
  setMembersStatus,
} from "~/members/lib/bulk-actions.server";

const CORE_INTENTS = new Set(["set-status"]);
const ROLE_GRANT_INTENTS = new Set(["core-title", "domain-lead"]);

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const text = (key: string) => String(form.get(key) ?? "");
  const ctx = { actorId: auth.user.sub, request };
  const memberIds = parseMemberIds(form.get("memberIds"));

  if (CORE_INTENTS.has(intent) && !(await isCore(auth.user.sub, request))) return forbidden(request);
  if (ROLE_GRANT_INTENTS.has(intent) && !(await canGrantRoles(auth.user.sub))) return forbidden(request);

  try {
    switch (intent) {
      case "add-to-group":
        if (!(await isCurrentMember(auth.user.sub, request))) return forbidden(request);
        return Response.json({
          ok: true,
          ...(await addMembersToGroup({
            ...ctx,
            manageAllGroups: await isCore(auth.user.sub, request),
            memberIds,
            groupId: text("groupId") || undefined,
            newGroupName: text("newGroupName"),
          })),
        });
      case "message":
        return Response.json({
          ok: true,
          ...(await messageMembers({ ...ctx, memberIds, subject: text("subject"), body: text("body") })),
        });
      case "core-title":
        return Response.json({
          ok: true,
          ...(await grantCoreTitleToMembers({ ...ctx, memberIds, leadTitle: text("leadTitle") })),
        });
      case "domain-lead":
        return Response.json({
          ok: true,
          ...(await addDomainLeadToMembers({ ...ctx, memberIds, domainId: text("domainId") })),
        });
      case "set-status": {
        const status = text("status");
        if (status !== "Active" && status !== "Alumni") {
          return Response.json({ error: "Pick a status." }, { status: 400 });
        }
        return Response.json({ ok: true, ...(await setMembersStatus({ ...ctx, memberIds, status })) });
      }
      default:
        return Response.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof BulkActionError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
