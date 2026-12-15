import { prisma } from "~/lib/db.server";
import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { currentTerm } from "~/lib/roles";

const EDUCATION_BOARD_SELECT = { id: true, name: true } as const;

export async function getEducationBoardProject(): Promise<{ id: string; name: string }> {
  const existing = await prisma.project.findFirst({
    where: { kind: "EducationBoard" },
    select: EDUCATION_BOARD_SELECT,
  });
  if (existing) return existing;
  try {
    return await prisma.project.create({
      data: { name: "Education", kind: "EducationBoard", sprintAnchor: "None" },
      select: EDUCATION_BOARD_SELECT,
    });
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "P2002") throw err;
    const raced = await prisma.project.findFirst({
      where: { kind: "EducationBoard" },
      select: EDUCATION_BOARD_SELECT,
    });
    if (!raced) throw err;
    return raced;
  }
}

export async function currentTermInstructorIds(request?: Request): Promise<Set<string>> {
  const term = await currentTerm(request);
  if (!term) return new Set();
  const rows = await prisma.instructorAssignment.findMany({
    where: { termId: term.id },
    select: { userId: true },
    distinct: ["userId"],
  });
  return new Set(rows.map((r) => r.userId));
}

export async function isCurrentTermInstructor(userId: string, request?: Request): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  const term = await currentTerm(request);
  if (!term) return false;
  const row = await prisma.instructorAssignment.findFirst({
    where: { userId, termId: term.id },
    select: { id: true },
  });
  return row !== null;
}

export async function isLinkableOffering(offeringId: string, now: Date = new Date()): Promise<boolean> {
  const row = await prisma.educationOffering.findFirst({
    where: {
      id: offeringId,
      status: { not: "Archived" },
      OR: [{ endsAt: null }, { endsAt: { gte: now } }],
    },
    select: { id: true },
  });
  return row !== null;
}
