import { runOfferingAction } from "~/education/lib/offerings.server";
import { setSessionCheckInOpen } from "~/education/lib/session-checkin.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { toDatetimeLocal } from "~/education/lib/datetime-local";
import { APPLICATION_TZ, zonedDateTimeLocalToUtc } from "~/lib/timezone";
import { prisma } from "~/lib/db.server";
import { isoDatetime } from "./dates";
import {
  requireForAction,
  McpNotFoundError,
  McpForbiddenError,
  McpInvalidError,
  type McpCtx,
  type McpTool,
} from "../../registry";

export const MANAGE_EDUCATION_SESSION_TOOL = {
  name: "manage_education_session",
  description:
    "Create, update, delete or bulk-generate sessions for an education offering, or open and close the self-check-in QR window. Actions: create · update · delete · generate_series · set_check_in_open. update keeps any field you omit; pass an empty string to clear one. generate_series runs in weekday mode or interval mode; sessions are always renumbered chronologically. Instructor or Core only.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "update", "delete", "generate_series", "set_check_in_open"],
      },
      offeringId: { type: "string", minLength: 1 },
      sessionId: {
        type: "string",
        description: "Required for update and delete.",
      },
      datetime: {
        type: "string",
        description: "ISO datetime start. Required for create.",
      },
      endsAt: {
        type: "string",
        description: "ISO datetime end. Required for create; must be after datetime. On update, moving datetime without endsAt keeps the session's length.",
      },
      title: { type: "string", description: "Optional session title." },
      location: { type: "string", description: "Optional location." },
      notes: { type: "string", description: "Optional notes." },
      recordingUrl: {
        type: "string",
        description: "Optional recording URL (update only).",
      },
      weekdays: {
        type: "array",
        items: { type: "number", minimum: 0, maximum: 6 },
        description:
          "generate_series weekday mode: weekdays to meet on (0=Sunday … 6=Saturday), e.g. [1,3] for Mon/Wed.",
      },
      startDate: {
        type: "string",
        description: "generate_series weekday mode: YYYY-MM-DD the series starts the week of.",
      },
      startTime: {
        type: "string",
        description: "generate_series weekday mode: HH:MM start time for each session.",
      },
      endTime: {
        type: "string",
        description: "generate_series weekday mode: HH:MM end time for each session. Required; must be after startTime.",
      },
      weeks: {
        type: "number",
        description: "generate_series weekday mode: how many weeks to repeat (max 26, default 1).",
      },
      startDatetime: {
        type: "string",
        description: "generate_series interval mode: ISO datetime of the first session.",
      },
      count: {
        type: "number",
        description: "generate_series interval mode: number of sessions (max 30).",
      },
      intervalDays: {
        type: "number",
        description: "generate_series interval mode: days between sessions (max 30, default 7).",
      },
      durationMinutes: {
        type: "number",
        description: "generate_series interval mode: length of each session in minutes. Required in interval mode.",
      },
      open: {
        type: "boolean",
        description:
          "set_check_in_open: true to open the QR check-in window, false to close it.",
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
  sessionId?: string;
  datetime?: string;
  endsAt?: string;
  title?: string;
  location?: string;
  notes?: string;
  recordingUrl?: string;
  weekdays?: number[];
  startDate?: string;
  startTime?: string;
  endTime?: string;
  weeks?: number;
  startDatetime?: string;
  count?: number;
  intervalDays?: number;
  durationMinutes?: number;
  open?: boolean;
};

function shiftedEnd(stored: { datetime: Date; endsAt: Date }, newStart: string | undefined): Date {
  if (!newStart) return stored.endsAt;
  const start = zonedDateTimeLocalToUtc(newStart, APPLICATION_TZ);
  if (!start) return stored.endsAt;
  return new Date(start.getTime() + (stored.endsAt.getTime() - stored.datetime.getTime()));
}

export async function runManageEducationSession(ctx: McpCtx, args: Args) {
  requireForAction(args.action, args, {
    create: ["datetime", "endsAt"],
    update: ["sessionId"],
    delete: ["sessionId"],
    generate_series: [],
    set_check_in_open: ["sessionId"],
  });

  if (!(await isOfferingManager(ctx.user.id, args.offeringId))) {
    throw new McpForbiddenError();
  }

  args = { ...args };
  for (const field of ["datetime", "endsAt", "startDatetime"] as const) {
    if (args[field]) args[field] = isoDatetime(args[field], field);
  }

  if (args.action === "set_check_in_open") {
    const result = await setSessionCheckInOpen({
      request: ctx.request,
      offeringId: args.offeringId,
      sessionId: args.sessionId!,
      open: args.open ?? false,
      actorId: ctx.user.id,
    });
    if ("error" in result) {
      if (result.status === 404) throw new McpNotFoundError(result.error);
      throw new McpInvalidError(result.error);
    }
    return { ok: true, id: args.sessionId ?? null };
  }

  const intentMap: Record<string, string> = {
    create: "add-session",
    update: "update-session",
    delete: "delete-session",
    generate_series: "generate-sessions",
  };
  const intent = intentMap[args.action];

  const fd = new FormData();
  fd.set("intent", intent);
  fd.set("offeringId", args.offeringId);

  if (args.sessionId) fd.set("sessionId", args.sessionId);
  if (args.action === "update") {
    const stored = await prisma.educationSession.findUnique({
      where: { id: args.sessionId! },
      select: {
        offeringId: true,
        datetime: true,
        endsAt: true,
        title: true,
        location: true,
        notes: true,
        recordingUrl: true,
      },
    });
    if (!stored || stored.offeringId !== args.offeringId) {
      throw new McpNotFoundError("Session not found");
    }
    fd.set("datetime", args.datetime ?? toDatetimeLocal(stored.datetime));
    fd.set("endsAt", args.endsAt ?? toDatetimeLocal(shiftedEnd(stored, args.datetime)));
    fd.set("title", args.title ?? stored.title ?? "");
    fd.set("location", args.location ?? stored.location ?? "");
    fd.set("notes", args.notes ?? stored.notes ?? "");
    fd.set("recordingUrl", args.recordingUrl ?? stored.recordingUrl ?? "");
  } else {
    if (args.datetime) fd.set("datetime", args.datetime);
    if (args.endsAt !== undefined) fd.set("endsAt", args.endsAt);
    if (args.title !== undefined) fd.set("title", args.title);
    if (args.location !== undefined) fd.set("location", args.location);
    if (args.notes !== undefined) fd.set("notes", args.notes);
    if (args.recordingUrl !== undefined) fd.set("recordingUrl", args.recordingUrl);
  }
  if (args.weekdays) for (const d of args.weekdays) fd.append("weekdays", String(d));
  if (args.startDate) fd.set("startDate", args.startDate);
  if (args.startTime) fd.set("startTime", args.startTime);
  if (args.endTime) fd.set("endTime", args.endTime);
  if (args.weeks !== undefined) fd.set("weeks", String(args.weeks));
  if (args.startDatetime) fd.set("startDatetime", args.startDatetime);
  if (args.count !== undefined) fd.set("count", String(args.count));
  if (args.intervalDays !== undefined) fd.set("intervalDays", String(args.intervalDays));
  if (args.durationMinutes !== undefined) fd.set("durationMinutes", String(args.durationMinutes));

  const result = await runOfferingAction(fd, ctx.user.id, ctx.request);

  if ("error" in result) {
    if (result.status === 404) throw new McpNotFoundError(result.error);
    throw new McpInvalidError(result.error);
  }

  return { ok: true, id: result.id ?? null };
}

export const MANAGE_EDUCATION_SESSION: McpTool = {
  def: MANAGE_EDUCATION_SESSION_TOOL,
  run: (ctx: McpCtx, args) => runManageEducationSession(ctx, args as Args),
};
