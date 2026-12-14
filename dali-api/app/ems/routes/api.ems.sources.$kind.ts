import type { Route } from "./+types/api.ems.sources.$kind";
import { prisma } from "~/lib/db.server";
import { requireEmsSource } from "~/ems/access.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const gate = await requireEmsSource(request, params.kind);
  if (!gate.ok) return gate.response;

  const [user, items] = await Promise.all([
    prisma.user.findUnique({
      where: { id: gate.auth.user.sub },
      select: { firstName: true, lastName: true, email: true, phoneNumber: true },
    }),
    gate.source.list(),
  ]);
  return Response.json({
    me: {
      firstName: user?.firstName ?? "",
      lastName: user?.lastName ?? "",
      email: user?.email ?? null,
      phone: user?.phoneNumber ?? null,
    },
    items,
  });
}
