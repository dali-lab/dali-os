// MCP `delete_epic` — Core or project member. Deletes the epic's stories; its
// tasks stay and lose the epic and story link.

import { prisma } from "~/lib/db.server";
import { deleteEpic } from "~/projects/lib/epics.server";
import { canEditProject } from "./access";

export const DELETE_EPIC_PROPERTIES = {
  epicId: { type: "string", minLength: 1 },
};

export const DELETE_EPIC_REQUIRED = ["epicId"];

type Input = { epicId: string };

export class DeleteEpicError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "DeleteEpicError";
  }
}

export async function runDeleteEpic(callerId: string, input: Input) {
  const epic = await prisma.epic.findUnique({
    where: { id: input.epicId },
    select: { id: true, projectId: true, title: true },
  });
  if (!epic) throw new DeleteEpicError("Epic not found", 404);

  if (!(await canEditProject(callerId, epic.projectId))) {
    throw new DeleteEpicError("Forbidden", 403);
  }

  await deleteEpic({
    epicId: input.epicId,
    projectId: epic.projectId,
    title: epic.title,
    actorId: callerId,
  });

  return { ok: true, epicId: input.epicId };
}
