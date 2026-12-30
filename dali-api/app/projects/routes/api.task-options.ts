import { resolvePhotoUrl } from "~/lib/photo";
import type { Route } from "./+types/api.task-options";
import { prisma } from "~/lib/db.server";
import { requireAuth, requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { fullName } from "~/lib/display";
import { USER_NAME_PHOTO_SELECT } from "~/lib/prisma-shapes";
import { isCore } from "~/lib/roles";
import { resolveProjectTeam } from "../lib/project-team.server";
import { getCoreBoardProject } from "~/projects/lib/core-board.server";
import { getEducationBoardProject, isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import { loadComposerBoardOptions } from "~/projects/lib/task-composer-options.server";

export type TaskOptionProject = {
  id: string;
  name: string;
  kind: "Standard" | "CoreBoard" | "EducationBoard";
  section: "lab" | "yours" | "all";
};

export const CORE_BOARD_NAME = "Core taskboard";
export const EDUCATION_BOARD_NAME = "Education taskboard";

// GET /api/task-options — the boards and projects the caller can add tasks to,
//   each tagged with a section (lab boards, the caller's projects, the rest).
// GET /api/task-options?projectId= — that board's assignable team, plus what the
//   composer needs to default its fields: sprint, suggested deadline, stories
//   or offerings. Both feed the doc editor's /task composer and task block.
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
          select: USER_NAME_PHOTO_SELECT,
        })
      : [];
    const members = (
      await Promise.all(
        users.map(async (u) => ({
          userId: u.id,
          name: fullName(u),
          domainId: team.domainByUserId?.get(u.id) ?? null,
          photoUrl: await resolvePhotoUrl(u.photoUrl),
        })),
      )
    ).sort((a, b) => a.name.localeCompare(b.name));
    const board = await loadComposerBoardOptions(projectId, team.kind, request);
    return withCors(request, Response.json({ members, viewerId: gate.auth.user.sub, ...board }));
  }

  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const userId = auth.user.sub;
  const core = await isCore(userId);
  const instructor = !core && (await isCurrentTermInstructor(userId, request));
  const [projects, coreBoard, educationBoard] = await Promise.all([
    prisma.project.findMany({
      where: {
        status: { not: "Archived" },
        kind: "Standard",
        ...(core ? {} : { assignments: { some: { userId } } }),
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    core ? getCoreBoardProject() : null,
    core || instructor ? getEducationBoardProject() : null,
  ]);
  const yours = core
    ? new Set(
        (
          await prisma.project.findMany({
            where: { status: { not: "Archived" }, kind: "Standard", assignments: { some: { userId } } },
            select: { id: true },
          })
        ).map((p) => p.id),
      )
    : new Set(projects.map((p) => p.id));

  const options: TaskOptionProject[] = [
    ...(coreBoard ? [{ id: coreBoard.id, name: CORE_BOARD_NAME, kind: "CoreBoard" as const, section: "lab" as const }] : []),
    ...(educationBoard
      ? [{ id: educationBoard.id, name: EDUCATION_BOARD_NAME, kind: "EducationBoard" as const, section: "lab" as const }]
      : []),
    ...projects.map((p) => ({
      id: p.id,
      name: p.name,
      kind: "Standard" as const,
      section: yours.has(p.id) ? ("yours" as const) : ("all" as const),
    })),
  ];
  return withCors(request, Response.json({ projects: options }));
}
