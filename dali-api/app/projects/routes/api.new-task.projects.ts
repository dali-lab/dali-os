import type { Route } from "./+types/api.new-task.projects";
import { prisma } from "~/lib/db.server";
import { requireLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { isCore } from "~/lib/roles";
import { listMyProjects } from "../lib/my-projects.server";

// GET /api/new-task/projects — the boards the viewer can add a task to: every
// live project for Core (plus the Core board), the projects they are staffed
// on for everyone else.

export async function loader({ request }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const userId = gate.auth.user.sub;

  if (await isCore(userId, request)) {
    const rows = await prisma.project.findMany({
      where: { kind: "Standard", status: { not: "Archived" } },
      orderBy: { name: "asc" },
      take: 300,
      select: { id: true, name: true },
    });
    return withCors(request, Response.json({ projects: rows, core: true }));
  }
  const mine = await listMyProjects(userId, {});
  const projects = mine.projects
    .filter((p) => p.status !== "Archived")
    .map((p) => ({ id: p.id, name: p.name }));
  return withCors(request, Response.json({ projects, core: false }));
}
