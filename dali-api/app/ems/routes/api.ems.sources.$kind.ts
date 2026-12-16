import type { Route } from "./+types/api.ems.sources.$kind";
import { prisma } from "~/lib/db.server";
import { requireEmsSource } from "~/ems/access.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const gate = await requireEmsSource(request, params.kind);
  if (!gate.ok) return gate.response;

  const [user, items] = await Promise.all([
    prisma.user.findUnique({
      where: { id: gate.auth.user.sub },
      select: {
        firstName: true,
        lastName: true,
        email: true,
        phoneNumber: true,
        preferredEmail: true,
        dartmouthEmail: true,
        daliEmail: true,
        personalEmail: true,
      },
    }),
    gate.source.list(),
  ]);
  return Response.json({
    me: {
      firstName: user?.firstName ?? "",
      lastName: user?.lastName ?? "",
      email: contactEmail(user),
      phone: user?.phoneNumber ?? null,
    },
    items,
  });
}

type ContactEmails = {
  email: string | null;
  preferredEmail: string | null;
  dartmouthEmail: string | null;
  daliEmail: string | null;
  personalEmail: string | null;
};

function contactEmail(user: ContactEmails | null): string | null {
  if (!user) return null;
  return user.dartmouthEmail || user.preferredEmail || user.daliEmail || user.personalEmail || user.email || null;
}
