import { prisma } from "~/lib/db.server";

export async function mentorsOf(menteeUserId: string, termId: string): Promise<string[]> {
  const pairs = await prisma.mentorshipPair.findMany({
    where: { menteeUserId, termId },
    select: { mentorUserId: true },
  });
  return [...new Set(pairs.map((p) => p.mentorUserId))];
}

export async function menteesOf(mentorUserId: string, termId: string): Promise<string[]> {
  const pairs = await prisma.mentorshipPair.findMany({
    where: { mentorUserId, termId },
    select: { menteeUserId: true },
  });
  return [...new Set(pairs.map((p) => p.menteeUserId))];
}
