// MCP `create_epic` — Core or project member. Mirrors api.projects.$id.epics.

import { prisma } from "~/lib/db.server";
import { createEpic } from "~/projects/lib/epics.server";
import { canEditProject } from "./access";
import { STATUS_OVERRIDE_PROPERTY, parseStatusOverride } from "./_status-override";

export const CREATE_EPIC_PROPERTIES = {
  projectId: { type: "string", minLength: 1 },
  title: { type: "string", minLength: 1, maxLength: 200 },
  description: { type: "string", maxLength: 5000 },
  statusOverride: STATUS_OVERRIDE_PROPERTY,
  startsAt: { type: "string", description: "Optional ISO timestamp." },
  endsAt: { type: "string", description: "Optional ISO timestamp." },
};

export const CREATE_EPIC_REQUIRED = ["projectId", "title"];

type Input = {
  projectId: string;
  title: string;
  description?: string;
  statusOverride?: string | null;
  startsAt?: string;
  endsAt?: string;
};

export class CreateEpicError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "CreateEpicError";
  }
}

function parseDate(v: string | undefined): Date | null | "invalid" {
  if (v === undefined || v === "") return null;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d : "invalid";
}

export async function runCreateEpic(callerId: string, input: Input) {
  if (!(await canEditProject(callerId, input.projectId))) {
    throw new CreateEpicError("Forbidden", 403);
  }

  const title = input.title.trim();
  if (!title) throw new CreateEpicError("Title is required", 400);

  const startsAt = parseDate(input.startsAt);
  const endsAt = parseDate(input.endsAt);
  if (startsAt === "invalid" || endsAt === "invalid") {
    throw new CreateEpicError("Invalid dates", 400);
  }
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw new CreateEpicError("End date must be after start date", 400);
  }

  const project = await prisma.project.findUnique({
    where: { id: input.projectId },
    select: { id: true },
  });
  if (!project) throw new CreateEpicError("Project not found", 404);

  const statusOverride = parseStatusOverride(input.statusOverride);
  const description = input.description?.trim() ?? "";
  const epic = await createEpic({
    projectId: input.projectId,
    fields: {
      title,
      description: description === "" ? null : description,
      statusOverride,
      startsAt,
      endsAt,
    },
    actorId: callerId,
  });

  return { id: epic.id };
}
