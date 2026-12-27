import type { Route } from "./+types/api.alumni-game.greeting";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";

// The line an alum set for when someone talks to them in the lab.
export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireLabMemberSession(request);
  if (!session.ok) return session.response;
  const id = new URL(request.url).searchParams.get("user");
  if (!id || id.length > 64) return Response.json({ error: "Pick someone to talk to." }, { status: 400 });
  const user = await prisma.user.findFirst({
    where: { id, pixelAvatar: { isNot: null } },
    select: { firstName: true, labGreeting: true },
  });
  if (!user) return Response.json({ error: "They're not in the lab." }, { status: 404 });
  return Response.json({ name: user.firstName, greeting: user.labGreeting?.trim() || null });
}
