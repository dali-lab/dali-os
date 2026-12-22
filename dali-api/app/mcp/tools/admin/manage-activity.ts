// MCP `manage_activity` — create/update/publish/archive/delete activities.
// Reuses ~/lib/activities.server.ts server functions. mcp:admin, Core leads only.

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import {
  listActivitiesForAdmin,
  createActivity,
  updateActivity,
  setActivityStatus,
  deleteActivity,
} from "~/lib/activities.server";
import { isActivityKind } from "~/lib/activities";
import {
  AdminForbiddenError as McpForbiddenError,
  AdminNotFoundError as McpNotFoundError,
  AdminInvalidError as McpInvalidError,
} from "./errors";
import type { McpCtx } from "../../registry";
import type { ActivityStatus } from "~/generated/prisma/client";
import { HUNT_SPOTS, huntSpotTarget, isHuntSpotKey, parseTargetId } from "~/activities/hunt-spots";
import { DEFAULT_HINT_POLICY, type HuntCode, type HuntConfig } from "~/lib/activities";

export const MANAGE_ACTIVITY_TOOL = {
  name: "manage_activity",
  description:
    "Manage time-boxed Activities (onboarding hunts and site modes). " +
    "action=create: create a new Draft activity (name + kind required). " +
    "action=update: update name/window/audience/termId, and a scavenger hunt's codes, hints and leaderboard. " +
    "Passing codes replaces the whole code list; a code keeps its progress when you pass its id (from get_activity) or the same value. " +
    "action=set_status: transition status to Published/Draft/Archived. " +
    "action=delete: delete a Draft activity with no events. " +
    "Core leads only.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "update", "set_status", "delete"],
        description: "Operation to perform.",
      },
      activityId: {
        type: "string",
        description: "Activity id (required for update/set_status/delete).",
      },
      name: {
        type: "string",
        description: "Activity name (required for create; optional for update).",
      },
      kind: {
        type: "string",
        enum: ["scavenger_hunt"],
        description: "Activity mechanic (required for create).",
      },
      termId: {
        type: "string",
        description: "Term id to associate (optional).",
      },
      startsAt: {
        type: "string",
        description: "ISO 8601 datetime for window start.",
      },
      endsAt: {
        type: "string",
        description: "ISO 8601 datetime for window end.",
      },
      audienceEveryone: {
        type: "boolean",
        description: "update: whether audience is all lab members.",
      },
      status: {
        type: "string",
        enum: ["Draft", "Published", "Archived"],
        description: "set_status: target status.",
      },
      codes: {
        type: "array",
        description: "update (scavenger hunt): the full list of codes, replacing the current one.",
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "Existing code id, to keep members' finds." },
            value: { type: "string", description: "What members type. Case doesn't matter." },
            label: { type: "string", description: "Short name shown in the clue list, e.g. Gallery." },
            description: { type: "string", description: "The clue members always see under the label." },
            hint: { type: "string", description: "Optional hint members can reveal." },
            points: { type: "integer", minimum: 0, maximum: 1000 },
            spot: {
              type: "string",
              enum: HUNT_SPOTS.map((s) => s.key),
              description: "Where on the site the code shows. Omit for a code found elsewhere.",
            },
            targetId: {
              type: "string",
              description:
                "calendar-checkin only: the meeting id. Anyone marked here for that meeting gets the code, whenever they checked in.",
            },
          },
          required: ["value"],
          additionalProperties: false,
        },
      },
      leaderboard: {
        type: "string",
        enum: ["public", "core", "off"],
        description: "update (scavenger hunt): who sees the leaderboard.",
      },
      hintMode: {
        type: "string",
        enum: ["free", "points", "delay"],
        description: "update (scavenger hunt): how members reveal hints.",
      },
      hintPenalty: { type: "integer", minimum: 0, description: "hintMode=points: points per hint." },
      hintDelayMinutes: {
        type: "integer",
        minimum: 0,
        description: "hintMode=delay: minutes after the start before hints unlock.",
      },
      instructionsUrl: { type: "string", description: "update (scavenger hunt): link to a clue doc." },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:admin" as const,
};

type Args = {
  action: string;
  activityId?: string;
  name?: string;
  kind?: string;
  termId?: string;
  startsAt?: string;
  endsAt?: string;
  audienceEveryone?: boolean;
  status?: string;
  codes?: Partial<HuntCode>[];
  leaderboard?: HuntConfig["leaderboard"];
  hintMode?: "free" | "points" | "delay";
  hintPenalty?: number;
  hintDelayMinutes?: number;
  instructionsUrl?: string;
};

const HUNT_CONFIG_KEYS = [
  "codes",
  "leaderboard",
  "hintMode",
  "hintPenalty",
  "hintDelayMinutes",
  "instructionsUrl",
] as const;

function readHuntConfig(config: unknown): HuntConfig {
  const c = (config ?? {}) as Partial<HuntConfig>;
  return {
    codes: Array.isArray(c.codes) ? c.codes : [],
    leaderboard: c.leaderboard ?? "public",
    instructionsUrl: c.instructionsUrl,
    hintPolicy: { ...DEFAULT_HINT_POLICY, ...(c.hintPolicy ?? {}) },
  };
}

// Keeps an existing code's id when the caller names it or reuses its value, so
// members' finds (keyed on the id) survive an edit.
function mergeHuntConfig(existing: HuntConfig, args: Args): HuntConfig {
  const next: HuntConfig = { ...existing, hintPolicy: { ...existing.hintPolicy! } };
  if (args.codes) {
    const byId = new Map(existing.codes.map((c) => [c.id, c]));
    const byValue = new Map(existing.codes.map((c) => [c.value.trim().toLowerCase(), c]));
    next.codes = args.codes.map((c) => {
      const value = (c.value ?? "").trim();
      if (!value) throw new McpInvalidError("Every code needs a value.");
      if (c.spot !== undefined && !isHuntSpotKey(c.spot)) {
        throw new McpInvalidError(
          `Unknown spot "${c.spot}". Use one of: ${HUNT_SPOTS.map((s) => s.key).join(", ")}.`,
        );
      }
      const prior = (c.id && byId.get(c.id)) || byValue.get(value.toLowerCase());
      return {
        id: prior?.id ?? crypto.randomUUID(),
        value,
        label: c.label?.trim() ?? "",
        description: c.description?.trim() ?? "",
        hint: c.hint?.trim() ?? "",
        points: c.points ?? 1,
        ...(c.spot ? { spot: c.spot } : {}),
        ...(c.spot && c.targetId && huntSpotTarget(c.spot) ? { targetId: parseTargetId(c.targetId) } : {}),
      };
    });
    const values = next.codes.map((c) => c.value.toLowerCase());
    if (new Set(values).size !== values.length) {
      throw new McpInvalidError("Two codes have the same value.");
    }
  }
  if (args.leaderboard) next.leaderboard = args.leaderboard;
  if (args.instructionsUrl !== undefined) next.instructionsUrl = args.instructionsUrl || undefined;
  if (args.hintMode) next.hintPolicy!.mode = args.hintMode;
  if (args.hintPenalty !== undefined) next.hintPolicy!.penalty = args.hintPenalty;
  if (args.hintDelayMinutes !== undefined) next.hintPolicy!.delayMinutes = args.hintDelayMinutes;
  return next;
}

export async function runManageActivity(ctx: McpCtx, args: Args) {
  if (!(await isCore(ctx.user.id))) {
    throw new McpForbiddenError("Only Core leads can manage activities.");
  }

  const { action } = args;

  if (action === "create") {
    if (!args.name?.trim()) throw new McpInvalidError("name is required for create.");
    if (!args.kind || !isActivityKind(args.kind)) {
      throw new McpInvalidError("Valid kind is required for create (e.g. scavenger_hunt).");
    }
    const now = new Date();
    const activity = await createActivity(
      {
        kind: args.kind,
        name: args.name.trim(),
        termId: args.termId ?? null,
        startsAt: args.startsAt ? new Date(args.startsAt) : now,
        endsAt: args.endsAt
          ? new Date(args.endsAt)
          : new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      },
      ctx.user.id,
      ctx.request,
    );
    return { ok: true, id: activity.id };
  }

  if (action === "update") {
    if (!args.activityId) throw new McpInvalidError("activityId is required for update.");
    const existing = await prisma.activity.findUnique({
      where: { id: args.activityId },
      select: { id: true, kind: true, config: true },
    });
    if (!existing) throw new McpNotFoundError("Activity not found.");
    const touchesConfig = HUNT_CONFIG_KEYS.some((k) => args[k] !== undefined);
    if (touchesConfig && existing.kind !== "scavenger_hunt") {
      throw new McpInvalidError("Codes, hints and leaderboard only apply to a scavenger hunt.");
    }
    const config = touchesConfig ? mergeHuntConfig(readHuntConfig(existing.config), args) : undefined;
    await updateActivity(args.activityId, {
      ...(config ? { config } : {}),
      ...(args.name ? { name: args.name.trim() } : {}),
      ...(args.termId !== undefined ? { termId: args.termId || null } : {}),
      ...(args.startsAt ? { startsAt: new Date(args.startsAt) } : {}),
      ...(args.endsAt ? { endsAt: new Date(args.endsAt) } : {}),
      ...(args.audienceEveryone !== undefined
        ? { audienceEveryone: args.audienceEveryone }
        : {}),
    }, ctx.user.id, ctx.request);
    return { ok: true };
  }

  if (action === "set_status") {
    if (!args.activityId) throw new McpInvalidError("activityId is required for set_status.");
    if (!args.status || !["Draft", "Published", "Archived"].includes(args.status)) {
      throw new McpInvalidError("status must be Draft, Published, or Archived.");
    }
    const existing = await prisma.activity.findUnique({
      where: { id: args.activityId },
      select: { id: true },
    });
    if (!existing) throw new McpNotFoundError("Activity not found.");
    await setActivityStatus(args.activityId, args.status as ActivityStatus, ctx.user.id, ctx.request);
    return { ok: true };
  }

  if (action === "delete") {
    if (!args.activityId) throw new McpInvalidError("activityId is required for delete.");
    const eventCount = await prisma.activityEvent.count({
      where: { activityId: args.activityId },
    });
    if (eventCount > 0)
      throw new McpInvalidError(
        "This activity has participation events — archive it instead of deleting.",
      );
    const existing = await prisma.activity.findUnique({
      where: { id: args.activityId },
      select: { id: true, status: true },
    });
    if (!existing) throw new McpNotFoundError("Activity not found.");
    if (existing.status !== "Draft")
      throw new McpInvalidError("Only Draft activities can be deleted — archive it first.");
    await deleteActivity(args.activityId, ctx.user.id, ctx.request);
    return { ok: true };
  }

  throw new McpInvalidError(`Unknown action: ${action}`);
}
