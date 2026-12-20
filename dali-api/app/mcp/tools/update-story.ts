// MCP `update_story` — Core or project member. Mirrors api.stories.$id POST.

import { prisma } from "~/lib/db.server";
import { canEditProject } from "./access";
import { InvalidDependencyTargetError, OffTeamOwnerError } from "~/projects/lib/epics.server";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import {
  STORY_PRIORITIES,
  isStoryPriority,
  normStoryText,
  parseStoryDay,
  StoryMoveError,
  updateStory,
  type StoryFields,
} from "~/projects/lib/stories.server";
import { STATUS_OVERRIDE_PROPERTY, parseStatusOverride, rollupFields } from "./_status-override";

export const UPDATE_STORY_PROPERTIES = {
  storyId: { type: "string", minLength: 1 },
  title: { type: "string", minLength: 1, maxLength: 500 },
  notes: { type: "string", maxLength: 5000 },
  statusOverride: STATUS_OVERRIDE_PROPERTY,
  startsAt: {
    type: "string",
    description:
      "Date-only string (YYYY-MM-DD) or empty string to clear. Stored as UTC midnight.",
  },
  endsAt: {
    type: "string",
    description: "Date-only string (YYYY-MM-DD) or empty string to clear.",
  },
  priority: {
    type: "string",
    enum: [...STORY_PRIORITIES, ""] as string[],
    description:
      "Story priority (Must/Should/Could/Wont). Empty string clears.",
  },
  successMetric: {
    type: "string",
    description: "Success metric text. Empty string clears.",
  },
  acceptanceCriteria: {
    type: "string",
    description:
      "Acceptance criteria, one per line. Each line is added to the story's checklist as an unchecked item, skipping lines already on it. Never removes items; use set_checklist to edit or clear the checklist.",
  },
  category: {
    type: "string",
    description: "Category label. Empty string clears.",
  },
  dependsOn: {
    type: "array",
    items: { type: "string" },
    description:
      "Full replacement set of story ids this story depends on (waits for). Omit to leave unchanged; empty array clears all dependencies.",
  },
  ownerId: {
    type: ["string", "null"],
    description: "User id of the story's owner, who must be on the project team. Null or empty string clears.",
  },
  archived: {
    type: "boolean",
    description: "True archives the story (hidden from lists and the board by default), false restores it.",
  },
};

export const UPDATE_STORY_REQUIRED = ["storyId"];

type Input = {
  storyId: string;
  title?: string;
  notes?: string;
  statusOverride?: string | null;
  startsAt?: string;
  endsAt?: string;
  priority?: string;
  successMetric?: string;
  acceptanceCriteria?: string;
  category?: string;
  dependsOn?: string[];
  epicId?: string;
  ownerId?: string | null;
  archived?: boolean;
};

export class UpdateStoryError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "UpdateStoryError";
  }
}

export async function runUpdateStory(callerId: string, input: Input) {
  const story = await prisma.userStory.findUnique({
    where: { id: input.storyId },
    select: { id: true, archivedAt: true, epic: { select: { projectId: true } } },
  });
  if (!story) throw new UpdateStoryError("Story not found", 404);

  if (!(await canEditProject(callerId, story.epic.projectId))) {
    throw new UpdateStoryError("Forbidden", 403);
  }

  const data: StoryFields = {};

  if (input.title !== undefined) {
    const trimmed = input.title.trim();
    if (!trimmed) throw new UpdateStoryError("Title is required", 400);
    data.title = trimmed;
  }
  if (input.notes !== undefined) {
    const trimmed = input.notes.trim();
    data.notes = trimmed === "" ? null : trimmed;
  }
  const statusOverride = parseStatusOverride(input.statusOverride);
  if (statusOverride !== undefined) data.statusOverride = statusOverride;
  if (input.successMetric !== undefined) data.successMetric = normStoryText(input.successMetric);
  const acceptanceCriteria = normStoryText(input.acceptanceCriteria);
  if (acceptanceCriteria) data.acceptanceCriteria = acceptanceCriteria;
  if (input.category !== undefined) data.category = normStoryText(input.category);
  if (input.epicId !== undefined) data.epicId = input.epicId;
  if (input.ownerId !== undefined) data.ownerId = input.ownerId || null;
  if (input.archived !== undefined && input.archived !== Boolean(story.archivedAt)) {
    data.archivedAt = input.archived ? new Date() : null;
  }
  if (input.priority !== undefined) {
    if (input.priority === "" || input.priority === null) {
      data.priority = null;
    } else if (isStoryPriority(input.priority)) {
      data.priority = input.priority;
    } else {
      throw new UpdateStoryError("Invalid priority", 400);
    }
  }
  for (const key of ["startsAt", "endsAt"] as const) {
    const raw = input[key];
    if (raw === undefined) continue;
    if (raw === "" || raw === null) {
      data[key] = null;
      continue;
    }
    const parsed = parseStoryDay(raw);
    if (!parsed) {
      throw new UpdateStoryError(`Invalid ${key}`, 400);
    }
    data[key] = parsed;
  }

  const wantsDependencies = Array.isArray(input.dependsOn);
  if (Object.keys(data).length === 0 && !wantsDependencies) {
    return { ok: true, storyId: input.storyId, noop: true };
  }

  try {
    await updateStory({
      storyId: input.storyId,
      projectId: story.epic.projectId,
      fields: data,
      dependsOn: wantsDependencies ? input.dependsOn : undefined,
      actorId: callerId,
    });
  } catch (err) {
    if (err instanceof InvalidDependencyTargetError) {
      throw new UpdateStoryError("Invalid dependency target", 400);
    }
    if (err instanceof OffTeamOwnerError || err instanceof StoryMoveError) {
      throw new UpdateStoryError(err.message, 400);
    }
    throw err;
  }
  const rollup = (await loadProjectRollups(story.epic.projectId)).stories.get(input.storyId);
  return { ok: true, storyId: input.storyId, ...(rollup ? rollupFields(rollup) : {}) };
}
