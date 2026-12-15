import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors } from "~/lib/cors";

export type StoryGate =
  | { ok: true; storyId: string; projectId: string; userId: string }
  | { ok: false; response: Response };

export async function requireStoryEditAccess(request: Request, storyId: string): Promise<StoryGate> {
  const story = await prisma.userStory.findUnique({
    where: { id: storyId },
    select: { id: true, epic: { select: { projectId: true } } },
  });
  if (!story) {
    return { ok: false, response: withCors(request, Response.json({ error: "Story not found" }, { status: 404 })) };
  }
  const gate = await requireProjectEditAccess(request, story.epic.projectId);
  if (!gate.ok) return gate;
  return { ok: true, storyId: story.id, projectId: story.epic.projectId, userId: gate.auth.user.sub };
}
