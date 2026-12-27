import { prisma } from "~/lib/db.server";
import type { AudiencePerson } from "./audiences";

// Full-time staff are exempt from signing, so they never appear in a roster or a notification.
export async function hydrateSigners(userIds: Iterable<string>): Promise<AudiencePerson[]> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return [];
  return prisma.user.findMany({
    where: {
      id: { in: ids },
      NOT: { adminMembership: { is: { isStaff: true } } },
    },
    select: { id: true, firstName: true, lastName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}
