import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { tailorFixturePage } from "./guard-helper.server";

export async function loader({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const tailored = await tailorFixturePage(auth.user.sub, request);
  return { ...tailored, users: await prisma.user.findMany({ select: { id: true } }) };
}

export async function action({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  await prisma.user.update({ where: { id: auth.user.sub }, data: { action: "x", loader: "y" } as never });
  return null;
}
