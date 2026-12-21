import { prisma } from "~/lib/db.server";
import { canEditProject } from "./access";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { STATUS_OVERRIDE_PROPERTY, parseStatusOverride, rollupFields } from "./_status-override";
import { InvalidDependencyTargetError, archiveOwnerFields, updateEpic, type EpicFields } from "~/projects/lib/epics.server";
import { OffTeamError } from "~/projects/lib/project-team.server";
import { normStoryText } from "~/projects/lib/stories.server";

export const UPDATE_EPIC_PROPERTIES = {
  epicId: { type: "string", minLength: 1 },
  title: { type: "string", minLength: 1, maxLength: 200 },
  description: { type: "string", maxLength: 5000 },
  statusOverride: STATUS_OVERRIDE_PROPERTY,
  startsAt: { type: "string", description: "Empty string clears." },
  endsAt: { type: "string", description: "Empty string clears." },
  ownerId: {
    type: ["string", "null"],
    description: "User id of the epic's owner, who must be on the project team. Null or empty string clears.",
  },
  successMetric: {
    type: ["string", "null"],
    maxLength: 5000,
    description: "How the team will know the epic worked. Null or empty string clears.",
  },
  dependsOn: {
    type: "array",
    items: { type: "string" },
    description:
      "Full replacement set of epic ids this epic depends on (waits for), all in the same project. The epic's own id is dropped. Omit to leave unchanged; empty array clears all dependencies.",
  },
  archived: {
    type: "boolean",
    description: "True archives the epic (hidden from lists and the board by default), false restores it.",
  },
};

export const UPDATE_EPIC_REQUIRED = ["epicId"];

type Input = {
  epicId: string;
  title?: string;
  description?: string;
  statusOverride?: string | null;
  startsAt?: string;
  endsAt?: string;
  ownerId?: string | null;
  successMetric?: string | null;
  dependsOn?: string[];
  archived?: boolean;
};

export class UpdateEpicError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "UpdateEpicError";
  }
}

export async function runUpdateEpic(callerId: string, input: Input) {
  const epic = await prisma.epic.findUnique({
    where: { id: input.epicId },
    select: { id: true, projectId: true, startsAt: true, endsAt: true, archivedAt: true },
  });
  if (!epic) throw new UpdateEpicError("Epic not found", 404);

  if (!(await canEditProject(callerId, epic.projectId))) {
    throw new UpdateEpicError("Forbidden", 403);
  }

  const data: EpicFields = archiveOwnerFields(input, epic.archivedAt);

  if (input.title !== undefined) {
    const trimmed = input.title.trim();
    if (!trimmed) throw new UpdateEpicError("Title is required", 400);
    data.title = trimmed;
  }
  if (input.description !== undefined) {
    const trimmed = input.description.trim();
    data.description = trimmed === "" ? null : trimmed;
  }
  const statusOverride = parseStatusOverride(input.statusOverride);
  if (statusOverride !== undefined) data.statusOverride = statusOverride;
  if (input.successMetric !== undefined) data.successMetric = normStoryText(input.successMetric);
  if (input.startsAt !== undefined) {
    if (input.startsAt === "") data.startsAt = null;
    else {
      const d = new Date(input.startsAt);
      if (!Number.isFinite(d.getTime())) {
        throw new UpdateEpicError("Invalid start date", 400);
      }
      data.startsAt = d;
    }
  }
  if (input.endsAt !== undefined) {
    if (input.endsAt === "") data.endsAt = null;
    else {
      const d = new Date(input.endsAt);
      if (!Number.isFinite(d.getTime())) {
        throw new UpdateEpicError("Invalid end date", 400);
      }
      data.endsAt = d;
    }
  }

  const effStart = data.startsAt !== undefined ? data.startsAt : epic.startsAt;
  const effEnd = data.endsAt !== undefined ? data.endsAt : epic.endsAt;
  if (effStart && effEnd && effEnd <= effStart) {
    throw new UpdateEpicError("End date must be after start date", 400);
  }

  const wantsDependencies = Array.isArray(input.dependsOn);
  if (Object.keys(data).length === 0 && !wantsDependencies) {
    return { ok: true, epicId: input.epicId, noop: true };
  }

  try {
    await updateEpic({ epicId: input.epicId, projectId: epic.projectId, fields: data,
      dependsOn: wantsDependencies ? input.dependsOn : undefined,
      actorId: callerId,
    });
  } catch (err) {
    if (err instanceof InvalidDependencyTargetError) throw new UpdateEpicError("Invalid dependency target", 400);
    if (err instanceof OffTeamError) throw new UpdateEpicError(err.message, 400);
    throw err;
  }
  const rollups = await loadProjectRollups(epic.projectId);
  const rollup = rollups.epics.get(input.epicId);
  return { ok: true, epicId: input.epicId, ...(rollup ? rollupFields(rollup) : {}) };
}
