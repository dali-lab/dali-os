import { prisma } from "~/lib/db.server";

export async function loader() {
  return { users: await prisma.user.findMany({ select: { id: true } }) };
}

export function action() {
  return new Response(null, { status: 405 });
}
