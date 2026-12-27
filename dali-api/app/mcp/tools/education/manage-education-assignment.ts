import { APPLICATION_TZ, zonedDateTimeLocalToUtc } from "~/lib/timezone";
import { isoDatetime } from "./dates";
import {
  createAssignment,
  updateAssignment,
  deleteAssignment,
} from "~/education/lib/assignments.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { prisma } from "~/lib/db.server";
import {
  requireForAction,
  McpNotFoundError,
  McpForbiddenError,
  McpInvalidError,
  type McpCtx,
  type McpTool,
} from "../../registry";
import type { SubmissionType } from "~/generated/prisma/client";

export const MANAGE_EDUCATION_ASSIGNMENT_TOOL = {
  name: "manage_education_assignment",
  description:
    "Create, update, or delete an assignment within an education offering. Instructor or Core only. Assignments can be scoped to the whole offering or to a specific session.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "update", "delete"],
      },
      offeringId: { type: "string", minLength: 1 },
      assignmentId: {
        type: "string",
        description: "Required for update and delete.",
      },
      title: {
        type: "string",
        description: "Assignment title. Required for create.",
      },
      dueAt: {
        type: "string",
        description: "ISO datetime, or empty string for no due date. Without an offset it is read as Eastern time.",
      },
      submissionType: {
        type: "string",
        enum: ["Text", "File", "Mixed", "Link", "Doc", "Complete"],
        description:
          "How students submit: Text (rich text), File (upload), Mixed (both), Link (URL), Doc (collab doc), Complete (mark-done, no artifact). Required for create.",
      },
      sessionId: {
        type: "string",
        description: "If provided, scopes the assignment to a session (create only).",
      },
      points: {
        type: "number",
        description: "Optional point value (≥ 1). null means complete/incomplete grading. On update, omitted fields keep their stored values.",
      },
    },
    required: ["action", "offeringId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type Args = {
  action: string;
  offeringId: string;
  assignmentId?: string;
  title?: string;
  dueAt?: string;
  submissionType?: string;
  sessionId?: string;
  points?: number | null;
};

export async function runManageEducationAssignment(ctx: McpCtx, args: Args) {
  requireForAction(args.action, args, {
    create: ["title", "submissionType"],
    update: ["assignmentId"],
    delete: ["assignmentId"],
  });

  if (!(await isOfferingManager(ctx.user.id, args.offeringId))) {
    throw new McpForbiddenError();
  }

  const parseDueAt = (raw: string): Date | null => {
    if (raw.trim() === "") return null;
    const d = zonedDateTimeLocalToUtc(isoDatetime(raw, "dueAt"), APPLICATION_TZ);
    if (!d || Number.isNaN(d.getTime())) throw new McpInvalidError(`dueAt is not a valid date: ${raw}`);
    return d;
  };

  const parsePoints = (v: number | null | undefined): number | null => {
    if (v == null || !Number.isFinite(v) || v < 1) return null;
    return Math.round(v);
  };

  let result: { ok: true; id?: string } | { error: string; status: number };

  if (args.action === "create") {
    result = await createAssignment({
      request: ctx.request,
      offeringId: args.offeringId,
      sessionId: args.sessionId ?? null,
      title: args.title!,
      dueAt: args.dueAt === undefined ? null : parseDueAt(args.dueAt),
      submissionType: args.submissionType as SubmissionType,
      points: parsePoints(args.points),
      actorId: ctx.user.id,
    });
  } else if (args.action === "update") {
    const stored = await prisma.educationAssignment.findUnique({
      where: { id: args.assignmentId! },
      select: { title: true, dueAt: true, submissionType: true, points: true },
    });
    if (!stored) throw new McpNotFoundError("Assignment not found");
    result = await updateAssignment({
      request: ctx.request,
      assignmentId: args.assignmentId!,
      offeringId: args.offeringId,
      title: args.title ?? stored.title,
      dueAt: args.dueAt === undefined ? stored.dueAt : parseDueAt(args.dueAt),
      submissionType: (args.submissionType as SubmissionType | undefined) ?? stored.submissionType,
      points: args.points === undefined ? stored.points : parsePoints(args.points),
      actorId: ctx.user.id,
    });
  } else {
    result = await deleteAssignment({
      request: ctx.request,
      assignmentId: args.assignmentId!,
      offeringId: args.offeringId,
      actorId: ctx.user.id,
    });
  }

  if ("error" in result) {
    if (result.status === 404) throw new McpNotFoundError(result.error);
    throw new McpInvalidError(result.error);
  }

  return { ok: true, id: result.id ?? null };
}

export const MANAGE_EDUCATION_ASSIGNMENT: McpTool = {
  def: MANAGE_EDUCATION_ASSIGNMENT_TOOL,
  run: (ctx: McpCtx, args) => runManageEducationAssignment(ctx, args as Args),
};
