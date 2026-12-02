import { prisma } from "~/lib/db.server";
import type { ProjectKind, SprintAnchor } from "~/generated/prisma/client";

const BOARD_SELECT = { id: true, name: true } as const;

export type KindBoardData = { name: string; kind: ProjectKind; sprintAnchor?: SprintAnchor };

export async function getOrCreateKindBoard(data: KindBoardData): Promise<{ id: string; name: string }> {
  const kind = data.kind;
  const existing = await prisma.project.findFirst({ where: { kind }, select: BOARD_SELECT });
  if (existing) return existing;
  try {
    return await prisma.project.create({ data, select: BOARD_SELECT });
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "P2002") throw err;
    const raced = await prisma.project.findFirst({ where: { kind }, select: BOARD_SELECT });
    if (!raced) throw err;
    return raced;
  }
}
