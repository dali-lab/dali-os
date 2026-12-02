import type { Route } from "./+types/api.task-options";
import { prisma } from "~/lib/db.server";
import { requireAuth, requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { fullName } from "~/lib/display";
import { USER_NAME_SELECT } from "~/lib/prisma-shapes";
import { isCore } from "~/lib/roles";
import { resolveProjectTeam } from "../lib/project-team.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";

// GET /api/task-options — active projects the caller can add tasks to.
// GET /api/task-options?projectId= — that project's assignable team.
// Both feed the doc editor's /task composer and task block.
export async function loader({ request }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const projectId = new URL(request.url).searchParams.get("projectId");
  if (projectId) {
    const gate = await requireProjectEditAccess(request, projectId);
    if (!gate.ok) return gate.response;
    const team = await resolveProjectTeam(projectId, { request });
    const users = team.memberIds.size
      ? await prisma.user.findMany({
          where: { id: { in: [...team.memberIds] } },
          select: USER_NAME_SELECT,
        })
      : [];
    const members = users
      .map((u) => ({ userId: u.id, name: fullName(u) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return withCors(request, Response.json({ members }));
  }

  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const userId = auth.user.sub;
  const core = await isCore(userId);
  const [projects, coreBoard] = await Promise.all([
    prisma.project.findMany({
      where: {
        status: "Active",
        kind: "Standard",
        ...(core ? {} : { assignments: { some: { userId } } }),
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    core ? getCoreBoardProject() : null,
  ]);
  return withCors(request, Response.json({ projects: coreBoard ? [coreBoard, ...projects] : projects }));
}
