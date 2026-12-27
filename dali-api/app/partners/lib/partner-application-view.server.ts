import type { Prisma } from "~/generated/prisma/client";
import { partnerApplicationsWhere } from "~/partners/lib/partner-access";

export function partnerApplicationScope(
  ctx: { contact: { id: string }; memberships: { orgId: string }[] },
  applicationId: string,
): Prisma.PartnerApplicationWhereInput {
  return {
    AND: [{ id: applicationId }, partnerApplicationsWhere(ctx.contact.id, ctx.memberships.map((m) => m.orgId))],
  };
}
