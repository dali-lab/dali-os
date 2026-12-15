import { prisma } from "~/lib/db.server";
import { CONSOLE_SNAPSHOT } from "./console-model";

export async function recordNeedsYouCount(count: number): Promise<void> {
  const where = { projectId: CONSOLE_SNAPSHOT, provider: "needs-you" };
  const current = await prisma.infraSnapshot.findFirst({ where, orderBy: { fetchedAt: "desc" }, select: { payload: true } });
  if ((current?.payload as { count?: number } | null)?.count === count) return;
  const snap = await prisma.infraSnapshot.create({ data: { ...where, payload: { count } } });
  await prisma.infraSnapshot.deleteMany({ where: { ...where, id: { not: snap.id } } });
}

export async function storedNeedsYouCount(): Promise<number> {
  const snap = await prisma.infraSnapshot.findFirst({
    where: { projectId: CONSOLE_SNAPSHOT, provider: "needs-you" },
    orderBy: { fetchedAt: "desc" },
    select: { payload: true },
  });
  return (snap?.payload as { count?: number } | null)?.count ?? 0;
}
