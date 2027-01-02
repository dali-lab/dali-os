import { resolvePhotoUrl } from "~/lib/photo";
import { prisma } from "~/lib/db.server";
import { ACTIVE_LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";
import { listMyProjects } from "~/projects/lib/my-projects.server";
import type { ExpenseViewer } from "./access";

export async function listFilingOptions(viewer: ExpenseViewer) {
  const [people, projects] = await Promise.all([
    prisma.user.findMany({
      where: ACTIVE_LAB_MEMBER_WHERE,
      select: { id: true, firstName: true, lastName: true, photoUrl: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    viewer.isCore
      ? prisma.project.findMany({
          where: { kind: "Standard", status: { not: "Archived" } },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
          take: 300,
        })
      : listMyProjects(viewer.userId, {}).then((r) => r.projects.filter((p) => p.status !== "Archived").map((p) => ({ id: p.id, name: p.name }))),
  ]);
  return {
    people: await Promise.all(
      people.map(async (u) => ({
        id: u.id,
        name: `${u.firstName} ${u.lastName}`.trim(),
        photoUrl: await resolvePhotoUrl(u.photoUrl),
      })),
    ),
    projects,
  };
}
