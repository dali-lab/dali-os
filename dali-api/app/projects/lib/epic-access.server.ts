import { prisma } from "~/lib/db.server";
import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { withCors } from "~/lib/cors";
import { canReadBoardKind } from "./board-access.server";

export type EpicGate =
  | { ok: true; epicId: string; projectId: string; userId: string }
  | { ok: false; response: Response };

const notFound = (request: Request): EpicGate => ({
  ok: false,
  response: withCors(request, Response.json({ error: "Epic not found" }, { status: 404 })),
});

export async function requireEpicReadAccess(request: Request, epicId: string): Promise<EpicGate> {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate;
  const epic = await prisma.epic.findUnique({
    where: { id: epicId },
    select: { id: true, projectId: true, project: { select: { kind: true } } },
  });
  if (!epic || !(await canReadBoardKind(gate.auth.user.sub, epic.project.kind, request))) return notFound(request);
  return { ok: true, epicId: epic.id, projectId: epic.projectId, userId: gate.auth.user.sub };
}

export async function requireEpicEditAccess(request: Request, epicId: string): Promise<EpicGate> {
  const epic = await prisma.epic.findUnique({ where: { id: epicId }, select: { id: true, projectId: true } });
  if (!epic) return notFound(request);
  const gate = await requireProjectEditAccess(request, epic.projectId);
  if (!gate.ok) return gate;
  return { ok: true, epicId: epic.id, projectId: epic.projectId, userId: gate.auth.user.sub };
}
