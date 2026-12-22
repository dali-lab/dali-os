// Scavenger-hunt mechanic — server half (specs/archive/activities.md §8). Validates the
// hunt config, records a dedup'd ActivityEvent when a member submits a correct
// code or reveals a hint, and derives progress + the leaderboard from the event
// stream. Codes are submitted from the activity modal, which is reachable from
// any page — nothing about a hunt is tied to a route.

import { z } from "zod";
import { prisma } from "~/lib/db.server";
import type { Activity } from "~/generated/prisma/client";
import {
  DEFAULT_HINT_POLICY,
  resolveHintState,
  type ActivityTeamView,
  type HuntConfig,
  type HuntHintPolicy,
} from "~/lib/activities";
import type { ActionOutcome, MechanicServer } from "./registry.server";
import { huntSpotKind, isHuntSpotKey, type HuntOverlay, type HuntSpotKey } from "../hunt-spots";
import { TASK_CHECKS } from "../hunt-spots.server";

const HuntCodeSchema = z.object({
  id: z.string().min(1),
  value: z.string().min(1).max(120),
  label: z.string().max(200).default(""),
  points: z.number().int().min(0).max(1000).default(1),
  hint: z.string().max(500).default(""),
  description: z.string().max(500).default(""),
  targetId: z.string().max(200).optional(),
  spot: z
    .string()
    .refine(isHuntSpotKey, "Unknown spot")
    .optional()
    .catch(undefined),
});

const HuntHintPolicySchema = z
  .object({
    mode: z.enum(["free", "points", "delay"]).default("free"),
    penalty: z.number().int().min(0).max(1000).default(0),
    delayMinutes: z.number().int().min(0).max(100_000).default(0),
  })
  .default(DEFAULT_HINT_POLICY);

const HuntConfigSchema = z.object({
  codes: z.array(HuntCodeSchema).max(200).default([]),
  leaderboard: z.enum(["public", "core", "off"]).default("public"),
  instructionsUrl: z.string().max(2000).optional(),
  hintPolicy: HuntHintPolicySchema,
});

function readConfig(activity: Activity): HuntConfig {
  const parsed = HuntConfigSchema.safeParse(activity.config);
  return parsed.success
    ? parsed.data
    : { codes: [], leaderboard: "public", hintPolicy: DEFAULT_HINT_POLICY };
}

const norm = (s: string) => s.trim().toLowerCase();

/** Distinct codes this member has found (dedup'd on refId). */
function countFound(userEvents: { type: string; refId: string }[]): number {
  return new Set(
    userEvents.filter((e) => e.type === "code_found").map((e) => e.refId),
  ).size;
}

// Reveal one code's hint, honoring the activity's hint policy. "free" always
// returns the text; "delay" gates on the unlock time; "points" records a
// (dedup'd) hint_revealed event carrying the negative point cost so the
// leaderboard reflects it, then returns the text.
async function revealHint(
  activity: Activity,
  userId: string,
  codeId: string,
): Promise<ActionOutcome> {
  const cfg = readConfig(activity);
  const code = cfg.codes.find((c) => c.id === codeId);
  if (!code || !code.hint) return { ok: false, message: "No hint for that clue." };
  const policy = cfg.hintPolicy ?? DEFAULT_HINT_POLICY;

  if (policy.mode === "delay") {
    const unlocksAt = new Date(activity.startsAt).getTime() + policy.delayMinutes * 60_000;
    if (Date.now() < unlocksAt) {
      return { ok: false, message: "This hint hasn't unlocked yet." };
    }
    return { ok: true, data: { hint: code.hint } };
  }

  if (policy.mode === "points") {
    const already = await prisma.activityEvent.findUnique({
      where: {
        activityId_userId_type_refId: {
          activityId: activity.id,
          userId,
          type: "hint_revealed",
          refId: code.id,
        },
      },
      select: { id: true },
    });
    if (!already) {
      await prisma.activityEvent.create({
        data: {
          activityId: activity.id,
          userId,
          type: "hint_revealed",
          refId: code.id,
          points: -policy.penalty,
        },
      });
    }
    return { ok: true, data: { hint: code.hint } };
  }

  return { ok: true, data: { hint: code.hint } }; // free
}

/**
 * The code a member may see at a spot right now: always for a hidden spot, and
 * for a task spot only once they've done the task since the hunt began.
 */
export async function resolveSpotCode(
  activity: Activity,
  userId: string,
  spot: HuntSpotKey,
): Promise<string | null> {
  const code = readConfig(activity).codes.find((c) => c.spot === spot);
  if (!code) return null;
  if (huntSpotKind(spot) === "hidden") return code.value;
  return (await taskDone(activity, userId, code)) ? code.value : null;
}

async function taskDone(activity: Activity, userId: string, code: HuntConfig["codes"][number]) {
  const check = code.spot ? TASK_CHECKS[code.spot] : undefined;
  return check ? check(userId, activity.startsAt, code.targetId) : false;
}

/**
 * Task codes this member has earned but not entered yet, by code id, so the
 * hunt can hand them over even when the task happened off the page (a scanned
 * pass, the mobile app).
 */
export async function unlockedTaskCodes(activity: Activity, userId: string): Promise<Record<string, string>> {
  const tasks = readConfig(activity).codes.filter((c) => c.spot && huntSpotKind(c.spot) === "task");
  if (tasks.length === 0) return {};
  const found = await prisma.activityEvent.findMany({
    where: { activityId: activity.id, userId, type: "code_found" },
    select: { refId: true },
  });
  const foundIds = new Set(found.map((e) => e.refId));
  const open = tasks.filter((c) => !foundIds.has(c.id));
  const done = await Promise.all(open.map((c) => taskDone(activity, userId, c)));
  return Object.fromEntries(open.filter((_, i) => done[i]).map((c) => [c.id, c.value]));
}

export const scavengerHuntServer: MechanicServer = {
  kind: "scavenger_hunt",

  parseConfig(input) {
    return HuntConfigSchema.parse(input);
  },

  overlayPayload(activity): HuntOverlay | null {
    const spots = readConfig(activity)
      .codes.map((c) => c.spot)
      .filter((s): s is HuntSpotKey => !!s);
    return spots.length ? { spots: [...new Set(spots)] } : null;
  },

  unlocks: unlockedTaskCodes,

  async onAction({ activity, userId, input }) {
    // Two actions share this handler: revealing a hint and submitting a code.
    if (typeof input.reveal === "string" && input.reveal.trim()) {
      return revealHint(activity, userId, input.reveal.trim());
    }

    const code = typeof input.code === "string" ? input.code : "";
    if (!code.trim()) return { ok: false, message: "Enter a code." };

    const cfg = readConfig(activity);
    const match = cfg.codes.find((c) => norm(c.value) === norm(code));
    if (!match) {
      return { ok: false, message: "That code isn't right — keep looking!" };
    }

    // Dedup on the (activityId, userId, type, refId) unique index: a re-submit
    // of an already-found code is a friendly no-op, not an error or a dupe.
    const existing = await prisma.activityEvent.findUnique({
      where: {
        activityId_userId_type_refId: {
          activityId: activity.id,
          userId,
          type: "code_found",
          refId: match.id,
        },
      },
      select: { id: true },
    });
    if (existing) {
      return { ok: true, message: "You already found this one.", data: { already: true } };
    }

    await prisma.activityEvent.create({
      data: {
        activityId: activity.id,
        userId,
        type: "code_found",
        refId: match.id,
        points: match.points,
      },
    });
    return {
      ok: true,
      message: `Found: ${match.label || match.value}`,
      data: { points: match.points },
    };
  },

  bannerSummary(activity, userEvents) {
    const total = readConfig(activity).codes.length;
    if (total === 0) return null;
    return `${countFound(userEvents)}/${total} found`;
  },

  summarize({ activity, userId, viewerIsCore, userEvents, allEvents, teams, viewerTeam }) {
    const cfg = readConfig(activity);
    const policy = cfg.hintPolicy ?? DEFAULT_HINT_POLICY;
    const total = cfg.codes.length;
    const nowMs = Date.now();
    const startsAtMs = new Date(activity.startsAt).getTime();
    const teamMode = activity.scoring === "Team";

    // In Team mode a partner's find is the member's find: progress, the struck-
    // through clue rows and an already-paid-for hint are all the team's, so read
    // the team's events wherever the individual's would do.
    const myEvents =
      teamMode && viewerTeam
        ? allEvents.filter((e) => viewerTeam.memberIds.includes(e.userId))
        : userEvents;

    const foundIds = new Set(
      myEvents.filter((e) => e.type === "code_found").map((e) => e.refId),
    );
    const revealedIds = new Set(
      myEvents.filter((e) => e.type === "hint_revealed").map((e) => e.refId),
    );
    // Who on the team entered each code — the surface credits a partner's find
    // ("found by Alex") instead of silently ticking a row the member never saw.
    const foundBy = new Map<string, string>();
    if (teamMode) {
      for (const e of myEvents) {
        if (e.type === "code_found" && !foundBy.has(e.refId)) foundBy.set(e.refId, e.userId);
      }
    }

    // One row per code for the checklist under the progress bar: the label
    // (never the code value), whether this member has found it, and — for a
    // code they haven't found that carries a hint — the hint state. The hint
    // text is included only when the policy permits showing it now, so
    // points/delay hold on the server; the client can't reveal early by reading
    // the payload.
    const clues = cfg.codes.map((c, i) => {
      const found = foundIds.has(c.id);
      // Only name a teammate — "found by you" is noise on your own row.
      const by = foundBy.get(c.id);
      const foundByUserId = found && by && by !== userId ? by : null;
      if (found || !c.hint) {
        return {
          id: c.id,
          label: c.label || `Code ${i + 1}`,
          description: c.description ?? "",
          found,
          foundByUserId,
          hint: null,
          cost: null,
          unlocksAt: null,
        };
      }
      const st = resolveHintState(policy, {
        revealed: revealedIds.has(c.id),
        nowMs,
        startsAtMs,
      });
      return {
        id: c.id,
        label: c.label || `Code ${i + 1}`,
        description: c.description ?? "",
        found,
        foundByUserId,
        hint: st.show ? c.hint : null,
        cost: st.cost,
        unlocksAt: st.unlocksAt,
      };
    });

    const progress = {
      total,
      found: foundIds.size,
      complete: total > 0 && foundIds.size >= total,
      foundCodeIds: [...foundIds],
      // Safe to send: just the clue-doc link, not any code values.
      instructionsUrl: cfg.instructionsUrl ?? null,
      hintMode: policy.mode,
      clues,
      // Team mode: who the member is hunting with, and the nudge for someone the
      // operator hasn't paired up yet (their finds only reach the board once
      // they're on a team — the events keep, they're pooled at read time).
      team: teamMode && viewerTeam ? { name: viewerTeam.name, memberIds: viewerTeam.memberIds } : null,
      teamless: teamMode && !viewerTeam,
    };

    // Leaderboard visibility is enforced here: "core" hides it from non-Core
    // viewers, "off" hides it entirely.
    let results: unknown = null;
    const visible =
      cfg.leaderboard === "public" || (cfg.leaderboard === "core" && viewerIsCore);
    if (visible) {
      // One bucket per competitor: a member in Individual mode, a team in Team
      // mode. Team mode also needs the dedup a single member gets for free from
      // the (activity, user, type, refId) unique index — two partners entering
      // the same code must not score it twice — so a code counts once per
      // bucket, on whichever event landed first.
      type Row = {
        id: string;
        userId: string | null;
        teamName: string | null;
        memberIds: string[];
        points: number;
        found: number;
        lastAt: number;
      };
      const teamByUser = new Map<string, ActivityTeamView>();
      if (teamMode) {
        for (const t of teams) for (const uid of t.memberIds) teamByUser.set(uid, t);
      }

      const rowsById = new Map<string, Row>();
      const countedRefs = new Set<string>(); // `${rowId}:${type}:${refId}`
      const bucketFor = (uid: string): Row | null => {
        if (!teamMode) {
          let row = rowsById.get(uid);
          if (!row) {
            row = { id: uid, userId: uid, teamName: null, memberIds: [uid], points: 0, found: 0, lastAt: 0 };
            rowsById.set(uid, row);
          }
          return row;
        }
        // Team mode ranks teams. Someone the operator hasn't paired up yet has
        // no bucket — their finds are kept and start counting the moment they
        // join a team (the surface tells them so).
        const team = teamByUser.get(uid);
        if (!team) return null;
        let row = rowsById.get(team.id);
        if (!row) {
          row = {
            id: team.id,
            userId: null,
            teamName: team.name,
            memberIds: team.memberIds,
            points: 0,
            found: 0,
            lastAt: 0,
          };
          rowsById.set(team.id, row);
        }
        return row;
      };

      // Oldest first, so the first event for a code is the one that scores it.
      const ordered = [...allEvents].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
      for (const e of ordered) {
        if (e.type !== "code_found" && e.type !== "hint_revealed") continue;
        const row = bucketFor(e.userId);
        if (!row) continue;
        const key = `${row.id}:${e.type}:${e.refId}`;
        if (countedRefs.has(key)) continue;
        countedRefs.add(key);
        row.points += e.points;
        if (e.type === "code_found") {
          row.found += 1;
          row.lastAt = Math.max(row.lastAt, new Date(e.createdAt).getTime());
        }
      }

      // Only rank competitors who've actually found something — a hint-only row
      // (negative points, zero finds) shouldn't appear on the board.
      const rows = [...rowsById.values()]
        .filter((r) => r.found > 0)
        .sort((a, b) => b.points - a.points || b.found - a.found || a.lastAt - b.lastAt);
      results = {
        visibility: cfg.leaderboard,
        total,
        mode: teamMode ? "team" : "individual",
        rows,
      };
    }

    return { progress, results };
  },
};
