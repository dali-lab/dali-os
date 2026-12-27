import { prisma } from "~/lib/db.server";
import { createStory, EpicArchivedError } from "~/projects/lib/stories.server";
import { canEditProject } from "./access";
import { STATUS_OVERRIDE_PROPERTY, parseStatusOverride } from "./_status-override";

export const CREATE_STORY_PROPERTIES = {
  epicId: { type: "string", minLength: 1 },
  title: { type: "string", minLength: 1, maxLength: 500 },
  notes: { type: "string", maxLength: 5000 },
  statusOverride: STATUS_OVERRIDE_PROPERTY,
};

export const CREATE_STORY_REQUIRED = ["epicId", "title"];

type Input = {
  epicId: string;
  title: string;
  notes?: string;
  statusOverride?: string | null;
};

export class CreateStoryError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "CreateStoryError";
  }
}

export async function runCreateStory(callerId: string, input: Input) {
  const statusOverride = parseStatusOverride(input.statusOverride);
  const title = input.title.trim();
  if (!title) throw new CreateStoryError("Title is required", 400);

  const epic = await prisma.epic.findUnique({
    where: { id: input.epicId },
    select: { id: true, projectId: true },
  });
  if (!epic) throw new CreateStoryError("Epic not found", 404);

  if (!(await canEditProject(callerId, epic.projectId))) {
    throw new CreateStoryError("Forbidden", 403);
  }

  const notes = input.notes?.trim() ?? "";
  try {
    const story = await createStory({
      epicId: input.epicId,
      projectId: epic.projectId,
      fields: { title, notes: notes === "" ? null : notes, statusOverride },
      actorId: callerId,
    });
    return { id: story.id };
  } catch (err) {
    if (err instanceof EpicArchivedError) throw new CreateStoryError(err.message, 400);
    throw err;
  }
}
