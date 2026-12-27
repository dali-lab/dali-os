import { prisma } from "~/lib/db.server";
import { requireLabMemberSession, requireProjectEditAccess } from "~/lib/auth";
import { withCors } from "~/lib/cors";
import { canReadBoardKind } from "./board-access.server";

export type StoryGate =
  | { ok: true; storyId: string; projectId: string; userId: string }
  | { ok: false; response: Response };

const notFound = (request: Request): StoryGate => ({
  ok: false,
  response: withCors(request, Response.json({ error: "Story not found" }, { status: 404 })),
});

export async function requireStoryReadAccess(request: Request, storyId: string): Promise<StoryGate> {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate;
  const story = await prisma.userStory.findUnique({
    where: { id: storyId },
    select: { id: true, epic: { select: { projectId: true, project: { select: { kind: true } } } } },
  });
  if (!story || !(await canReadBoardKind(gate.auth.user.sub, story.epic.project.kind, request))) {
    return notFound(request);
  }
  return { ok: true, storyId: story.id, projectId: story.epic.projectId, userId: gate.auth.user.sub };
}

export async function requireStoryEditAccess(request: Request, storyId: string): Promise<StoryGate> {
  const story = await prisma.userStory.findUnique({
    where: { id: storyId },
    select: { id: true, epic: { select: { projectId: true } } },
  });
  if (!story) return notFound(request);
  const gate = await requireProjectEditAccess(request, story.epic.projectId);
  if (!gate.ok) return gate;
  return { ok: true, storyId: story.id, projectId: story.epic.projectId, userId: gate.auth.user.sub };
}
